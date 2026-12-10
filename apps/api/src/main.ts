import 'reflect-metadata';
import { existsSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
import { HOST, PORT, paths } from './config';
import { PanelNotFoundFilter, rewriteNextSegmentUrl } from './lib/next-export';
import { saveUploadedZip } from './lib/upload';
import { badRequest, isMessageCode } from './messages';

async function bootstrap() {
  const adapter = new FastifyAdapter({
    // Open event streams would otherwise keep shutdown waiting forever.
    forceCloseConnections: true,
    // Plugin data such as Better Loot's loot tables can be several megabytes.
    bodyLimit: 32 * 1024 * 1024,
    rewriteUrl: (req: IncomingMessage) => rewriteNextSegmentUrl(req.url ?? '/'),
  });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, { logger: ['error', 'warn'] });

  // Export archives arrive as the raw request body; stream them to disk instead of memory.
  app
    .getHttpAdapter()
    .getInstance()
    .addContentTypeParser('application/zip', (_req, payload, done) => {
      saveUploadedZip(payload).then(
        (uploadedFile) => done(null, { uploadedFile }),
        (err: Error) => done(err, undefined),
      );
    });

  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      // Turns query strings into the DTO's types (page=2 → number).
      transform: true,
      // Our DTOs put a message code in `message`; answer with it so the panel can translate.
      exceptionFactory: (errors) => {
        const first = errors.flatMap((error) => Object.values(error.constraints ?? {}))[0];
        return isMessageCode(first) ? badRequest(first) : new BadRequestException(first ?? 'Invalid request.');
      },
    }),
  );
  // Lets ServerService let go of the Rust server cleanly on Ctrl+C (the server keeps running).
  app.enableShutdownHooks();

  // The built panel. In development `next dev` serves it instead and forwards /api here.
  if (existsSync(paths.panelOut)) {
    app.useStaticAssets({ root: paths.panelOut, prefix: '/', redirect: true });
    app.useGlobalFilters(new PanelNotFoundFilter(path.join(paths.panelOut, '404.html')));
  }

  // The Windows app runs this API in its own process and closes it before restarting (an update).
  (globalThis as { rustPanelApi?: { close(): Promise<void> } }).rustPanelApi = { close: () => app.close() };

  await app.listen(PORT, HOST);
  console.log(`Rust Panel is running: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
}

void bootstrap();
