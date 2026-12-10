import 'reflect-metadata';
import { existsSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
import { HOST, PORT, paths } from './config';
import { PanelNotFoundFilter, rewriteNextSegmentUrl } from './lib/next-export';
import { saveUploadedZip } from './lib/upload';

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
  // transform: turns query strings into the DTO's types (page=2 → number).
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  // Lets ServerService let go of the Rust server cleanly on Ctrl+C (the server keeps running).
  app.enableShutdownHooks();

  // The built panel. In development `next dev` serves it instead and forwards /api here.
  if (existsSync(paths.panelOut)) {
    app.useStaticAssets({ root: paths.panelOut, prefix: '/', redirect: true });
    app.useGlobalFilters(new PanelNotFoundFilter(path.join(paths.panelOut, '404.html')));
  }

  await app.listen(PORT, HOST);
  console.log(`Панель працює: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
}

void bootstrap();
