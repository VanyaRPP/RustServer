import { createReadStream } from 'node:fs';
import { type ArgumentsHost, Catch, type ExceptionFilter, NotFoundException } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

// Helpers for serving the panel's Next.js static export (apps/panel/out).

const SEGMENT_RE = /^(.*\/)__next\.([^/?]+)\.txt(\?.*)?$/;

/**
 * Next 16 prefetches a page's data as "<route>/__next.<segment>.__PAGE__.txt",
 * but the static export writes that file as "<route>/__next.<segment>/__PAGE__.txt".
 * Maps the first form onto the second. Other URLs pass through unchanged.
 */
export function rewriteNextSegmentUrl(url: string): string {
  const match = SEGMENT_RE.exec(url);
  if (!match) return url;
  const [, dir, name, query = ''] = match;
  const parts = name.split('.');
  if (parts.length < 2) return url; // e.g. __next._tree.txt, which exists as is.
  return `${dir}__next.${parts[0]}/${parts.slice(1).join('/')}.txt${query}`;
}

/** Unknown pages get the panel's own 404 page; /api keeps Nest's JSON errors. */
@Catch(NotFoundException)
export class PanelNotFoundFilter implements ExceptionFilter {
  constructor(private readonly notFoundPage: string) {}

  catch(exception: NotFoundException, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();

    if (req.method === 'GET' && !req.url.startsWith('/api/')) {
      void reply.code(404).type('text/html; charset=utf-8').send(createReadStream(this.notFoundPage));
      return;
    }
    void reply.code(404).send(exception.getResponse());
  }
}
