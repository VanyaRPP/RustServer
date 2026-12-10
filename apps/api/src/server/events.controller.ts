import { Controller, Get, Req, Res } from '@nestjs/common';
import type { ConsoleLine } from '@rust-panel/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ConsoleService } from '../console/console.service';
import { ServerService } from './server.service';

const FLUSH_MS = 100;
const HEARTBEAT_MS = 25_000;

/**
 * Server-Sent Events stream for the panel:
 * - `hello` {bootId} first, so the browser can drop lines from a previous panel run;
 * - `status` (PanelStatus) on connect and on every change;
 * - `lines` (ConsoleLine[]) with the backlog, then new lines in small batches.
 *
 * Written by hand rather than with @Sse() to control event ids (for Last-Event-ID),
 * batching and heartbeats.
 */
@Controller()
export class EventsController {
  constructor(
    private readonly log: ConsoleService,
    private readonly server: ServerService,
  ) {}

  @Get('events')
  stream(@Req() req: FastifyRequest, @Res() reply: FastifyReply): void {
    const { bootId } = this.log;
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      // no-transform keeps proxies (such as `next dev` rewrites) from compressing and buffering it.
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    const send = (event: string, data: unknown, id?: number) => {
      res.write(`${id !== undefined ? `id: ${bootId}:${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const sendLines = (lines: ConsoleLine[]) => {
      if (lines.length) send('lines', lines, lines[lines.length - 1].id);
    };

    send('hello', { bootId });
    send('status', this.server.getStatus());
    sendLines(this.log.linesAfter(this.lastSeenLine(req.headers['last-event-id'])));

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
    const onStatus = () => send('status', this.server.getStatus());
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);

    this.log.events.on('line', onLine);
    this.log.events.on('status', onStatus);
    req.raw.on('close', () => {
      this.log.events.off('line', onLine);
      this.log.events.off('status', onStatus);
      clearInterval(heartbeat);
      if (flushTimer) clearTimeout(flushTimer);
    });
  }

  /** Last line the browser has seen, from the Last-Event-ID header ("<bootId>:<lineId>"). */
  private lastSeenLine(header: string | string[] | undefined): number {
    const value = Array.isArray(header) ? header[0] : header;
    const [boot, id] = (value ?? '').split(':');
    return boot === this.log.bootId ? Number(id) || 0 : 0;
  }
}
