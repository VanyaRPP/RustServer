import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import type { FirewallState, NetworkCheck } from '@rust-panel/shared';
import { paths, USER_AGENT } from '../config';
import { ConsoleService } from '../console/console.service';
import { badGateway, conflict, errorText, msg } from '../messages';
import { IS_WINDOWS } from '../platform';
import { SettingsService } from '../settings/settings.service';
import { addMapping, addressFacing, externalIp, findGateway, getMapping, isPrivateIp, removeMapping, type Gateway } from './upnp';

const execFileAsync = promisify(execFile);

/** Answers with the address a request comes from, and nothing else is sent to it. */
const PUBLIC_IP_URL = 'https://api.ipify.org?format=json';

/**
 * Whether friends outside the home network can reach the server: the address the internet sees,
 * the router (over UPnP: its outside address, the forwarding rule) and the Windows firewall.
 * A computer cannot test itself from outside, so this finds the usual causes rather than proving
 * a connection: the real proof is a friend joining.
 */
@Injectable()
export class NetworkService {
  private last: NetworkCheck | null = null;

  constructor(
    private readonly settings: SettingsService,
    private readonly log: ConsoleService,
  ) {}

  lastCheck(): NetworkCheck | null {
    return this.last;
  }

  async check(): Promise<NetworkCheck> {
    const { port } = await this.settings.load();
    const [publicIp, gateway, firewall] = await Promise.all([this.publicIp(), findGateway().catch(() => null), this.firewall()]);

    let router: NetworkCheck['router'] = null;
    let lanIp: string | null = null;
    if (gateway) {
      lanIp = addressFacing(gateway.host);
      const outside = await externalIp(gateway).catch(() => null);
      const mapping = await getMapping(gateway, port).catch(() => null);
      router = {
        name: gateway.name,
        externalIp: outside,
        mapping,
        mappedHere: Boolean(mapping && lanIp && mapping.internalClient === lanIp && mapping.enabled),
      };
    }
    const outside = router?.externalIp ?? null;
    const cgnat = outside ? isPrivateIp(outside) || (publicIp !== null && outside !== publicIp) : null;

    this.last = { checkedAt: new Date().toISOString(), port, publicIp, router, cgnat, firewall, lanIp, program: paths.rustExe };
    return this.last;
  }

  /** Asks the router to forward the game port to this computer. */
  async openPort(): Promise<NetworkCheck> {
    const { gateway, port, lanIp } = await this.gateway();
    try {
      await addMapping(gateway, port, lanIp);
    } catch (err) {
      throw badGateway('network.upnpFailed', { error: errorText(err) });
    }
    this.log.write('panel', msg('network.portOpened', { port, address: lanIp }));
    return this.check();
  }

  async closePort(): Promise<NetworkCheck> {
    const { gateway, port } = await this.gateway();
    try {
      await removeMapping(gateway, port);
    } catch (err) {
      throw badGateway('network.upnpFailed', { error: errorText(err) });
    }
    this.log.write('panel', msg('network.portClosed', { port }));
    return this.check();
  }

  private async gateway(): Promise<{ gateway: Gateway; port: number; lanIp: string }> {
    const gateway = await findGateway();
    if (!gateway) throw conflict('network.noRouter');
    const lanIp = addressFacing(gateway.host);
    if (!lanIp) throw conflict('network.noRouter');
    return { gateway, port: (await this.settings.load()).port, lanIp };
  }

  private async publicIp(): Promise<string | null> {
    try {
      const res = await fetch(PUBLIC_IP_URL, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(5000),
      });
      const ip = ((await res.json()) as { ip?: unknown }).ip;
      return typeof ip === 'string' && /^[\d.]+$/.test(ip) ? ip : null;
    } catch {
      return null;
    }
  }

  /** Windows: the firewall's inbound rules for the server's program. Elsewhere: unknown. */
  private async firewall(): Promise<FirewallState> {
    if (!IS_WINDOWS) return 'unknown';
    const program = paths.rustExe.replace(/'/g, "''");
    const script =
      `$r = @(Get-NetFirewallApplicationFilter -Program '${program}' -ErrorAction SilentlyContinue | ` +
      `Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { $_.Direction -eq 'Inbound' -and $_.Enabled -eq 'True' }); ` +
      `if ($r.Count -eq 0) { 'none' } elseif (@($r | Where-Object { $_.Action -eq 'Block' }).Count -gt 0) { 'blocked' } else { 'allowed' }`;
    try {
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        windowsHide: true,
        timeout: 20_000,
      });
      const state = stdout.trim();
      return state === 'allowed' || state === 'blocked' || state === 'none' ? state : 'unknown';
    } catch {
      return 'unknown';
    }
  }
}
