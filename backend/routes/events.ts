import type { FastifyInstance } from 'fastify';
import type { ConsoleLine } from '../../shared/api';
import { BOOT_ID, bus, linesAfter } from '../events';
import { manager } from '../server';

const FLUSH_MS = 100;
const HEARTBEAT_MS = 25_000;

/** Last line the browser has seen, from the Last-Event-ID header ("<bootId>:<lineId>"). */
function lastSeenLine(header: string | string[] | undefined): number {
  const value = Array.isArray(header) ? header[0] : header;
  const [boot, id] = (value ?? '').split(':');
  return boot === BOOT_ID ? Number(id) || 0 : 0;
}

/**
 * Server-Sent Events stream for the UI:
 * - `hello` {bootId} first, so the browser can drop lines from a previous panel run;
 * - `status` (PanelStatus) on connect and on every change;
 * - `lines` (ConsoleLine[]) with the backlog, then new lines in small batches.
 */
export async function eventRoutes(app: FastifyInstance) {
  app.get('/events', (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    const send = (event: string, data: unknown, id?: number) => {
      res.write(`${id !== undefined ? `id: ${BOOT_ID}:${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const sendLines = (lines: ConsoleLine[]) => {
      if (lines.length) send('lines', lines, lines[lines.length - 1].id);
    };

    send('hello', { bootId: BOOT_ID });
    send('status', manager.getStatus());
    sendLines(linesAfter(lastSeenLine(req.headers['last-event-id'])));

    let queue: ConsoleLine[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    const onLine = (line: ConsoleLine) => {
      queue.push(line);
      flushTimer ??= setTimeout(() => {
        flushTimer = null;
        const batch = queue;
        queue = [];
        sendLines(batch);
      }, FLUSH_MS);
    };
    const onStatus = () => send('status', manager.getStatus());
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);

    bus.on('line', onLine);
    bus.on('status', onStatus);
    req.raw.on('close', () => {
      bus.off('line', onLine);
      bus.off('status', onStatus);
      clearInterval(heartbeat);
      if (flushTimer) clearTimeout(flushTimer);
    });
  });
}
