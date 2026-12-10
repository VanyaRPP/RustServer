import dgram from 'node:dgram';
import { networkInterfaces } from 'node:os';

// Just enough UPnP (Internet Gateway Device) to ask the home router for its outside address and
// to forward one UDP port: SSDP discovery on the local network, the device's description, and a
// few SOAP calls. Only routers on private addresses are ever contacted.

const SSDP_HOST = '239.255.255.250';
const SSDP_PORT = 1900;
const SEARCH = [
  'urn:schemas-upnp-org:device:InternetGatewayDevice:1',
  'urn:schemas-upnp-org:device:InternetGatewayDevice:2',
  'urn:schemas-upnp-org:service:WANIPConnection:1',
  'urn:schemas-upnp-org:service:WANIPConnection:2',
  'urn:schemas-upnp-org:service:WANPPPConnection:1',
];
const WAN_SERVICE_RE = /urn:schemas-upnp-org:service:WAN(IP|PPP)Connection:\d/;
const HTTP_TIMEOUT_MS = 4000;

export interface Gateway {
  name: string | null;
  /** The router's address in the local network. */
  host: string;
  controlUrl: string;
  serviceType: string;
}

const PRIVATE_RE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.)/;

/** Private or shared (CGNAT, 100.64/10) address: not reachable from the internet. */
export function isPrivateIp(ip: string): boolean {
  return PRIVATE_RE.test(ip);
}

/** IPv4 addresses of this computer's network adapters, with their masks. */
function localAddresses(): { address: string; netmask: string }[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((e): e is NonNullable<typeof e> => Boolean(e) && e!.family === 'IPv4' && !e!.internal)
    .map((e) => ({ address: e.address, netmask: e.netmask }));
}

const toInt = (ip: string) => ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;

/** This computer's address in the same network as `host`, if it has one. */
export function addressFacing(host: string): string | null {
  const target = toInt(host);
  const match = localAddresses().find(({ address, netmask }) => {
    const mask = toInt(netmask);
    return (toInt(address) & mask) === (target & mask);
  });
  return match?.address ?? null;
}

/** Asks the local network who is a router; returns the description URLs that answered. */
function search(timeoutMs: number): Promise<string[]> {
  return new Promise((resolve) => {
    const found = new Set<string>();
    const sockets: dgram.Socket[] = [];
    // One socket per adapter: with VPNs and virtual adapters around, the default one is often wrong.
    for (const { address } of localAddresses()) {
      const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      socket.on('error', () => socket.close());
      socket.on('message', (data) => {
        const location = /^location:\s*(\S+)/im.exec(data.toString('utf8'))?.[1];
        if (location) found.add(location);
      });
      socket.bind(0, address, () => {
        for (const st of SEARCH) {
          const message = `M-SEARCH * HTTP/1.1\r\nHOST: ${SSDP_HOST}:${SSDP_PORT}\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ${st}\r\n\r\n`;
          socket.send(message, SSDP_PORT, SSDP_HOST, () => {});
        }
      });
      sockets.push(socket);
    }
    setTimeout(() => {
      for (const socket of sockets) socket.close();
      resolve([...found]);
    }, timeoutMs);
  });
}

async function fetchText(url: string, init?: RequestInit): Promise<{ status: number; text: string }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
  return { status: res.status, text: await res.text() };
}

const tag = (xml: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`, 'i').exec(xml)?.[1]?.trim() ?? null;

/** Finds the router's WAN connection service. Null when no router answers over UPnP. */
export async function findGateway(timeoutMs = 2500): Promise<Gateway | null> {
  for (const location of await search(timeoutMs)) {
    let url: URL;
    try {
      url = new URL(location);
    } catch {
      continue;
    }
    if (url.protocol !== 'http:' || !isPrivateIp(url.hostname)) continue;
    try {
      const { text } = await fetchText(location);
      for (const block of text.split(/<service>/i).slice(1)) {
        const serviceType = tag(block, 'serviceType');
        const control = tag(block, 'controlURL');
        if (!serviceType || !control || !WAN_SERVICE_RE.test(serviceType)) continue;
        const base = tag(text, 'URLBase') || location;
        return {
          name: tag(text, 'friendlyName') ?? tag(text, 'modelName'),
          host: url.hostname,
          controlUrl: new URL(control, base).toString(),
          serviceType,
        };
      }
    } catch {
      // That device did not answer; try the next.
    }
  }
  return null;
}

const escapeXml = (value: string) => value.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** One UPnP call. Throws with the router's error code (e.g. 714: no such mapping). */
async function call(gateway: Gateway, action: string, args: Record<string, string | number>): Promise<string> {
  const body =
    '<?xml version="1.0"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    `<s:Body><u:${action} xmlns:u="${gateway.serviceType}">` +
    Object.entries(args)
      .map(([k, v]) => `<${k}>${escapeXml(String(v))}</${k}>`)
      .join('') +
    `</u:${action}></s:Body></s:Envelope>`;
  const { status, text } = await fetchText(gateway.controlUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${gateway.serviceType}#${action}"` },
    body,
  });
  if (status !== 200) {
    const code = tag(text, 'errorCode');
    throw Object.assign(new Error(`${action}: ${tag(text, 'errorDescription') ?? `HTTP ${status}`}`), { upnpCode: code });
  }
  return text;
}

export async function externalIp(gateway: Gateway): Promise<string | null> {
  return tag(await call(gateway, 'GetExternalIPAddress', {}), 'NewExternalIPAddress');
}

export async function getMapping(
  gateway: Gateway,
  port: number,
): Promise<{ internalClient: string; enabled: boolean; description: string } | null> {
  try {
    const xml = await call(gateway, 'GetSpecificPortMappingEntry', {
      NewRemoteHost: '',
      NewExternalPort: port,
      NewProtocol: 'UDP',
    });
    return {
      internalClient: tag(xml, 'NewInternalClient') ?? '',
      enabled: tag(xml, 'NewEnabled') !== '0',
      description: tag(xml, 'NewPortMappingDescription') ?? '',
    };
  } catch (err) {
    // 714 NoSuchEntryInArray: nothing forwarded on that port.
    if ((err as { upnpCode?: string }).upnpCode === '714') return null;
    throw err;
  }
}

export async function addMapping(gateway: Gateway, port: number, client: string): Promise<void> {
  await call(gateway, 'AddPortMapping', {
    NewRemoteHost: '',
    NewExternalPort: port,
    NewProtocol: 'UDP',
    NewInternalPort: port,
    NewInternalClient: client,
    NewEnabled: 1,
    NewPortMappingDescription: 'Rust Panel (Rust server)',
    NewLeaseDuration: 0,
  });
}

export async function removeMapping(gateway: Gateway, port: number): Promise<void> {
  await call(gateway, 'DeletePortMapping', { NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'UDP' });
}
