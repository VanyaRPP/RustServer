import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { paths } from '../config';
import { msg } from '../messages';

/** Export archives are a few megabytes; a world with many players stays well under this. */
export const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024;

/** Writes a request body to runtime/imports/upload-<time>.zip and returns the path. */
export async function saveUploadedZip(body: IncomingMessage): Promise<string> {
  await mkdir(paths.imports, { recursive: true });
  const file = path.join(paths.imports, `upload-${Date.now()}.zip`);
  let received = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length;
      // Outside Nest's handlers: Fastify turns `statusCode` into the response status.
      if (received > MAX_UPLOAD_BYTES) callback(Object.assign(new Error(msg('transfer.tooLarge').text), { statusCode: 413 }));
      else callback(null, chunk);
    },
  });
  try {
    await pipeline(body, limit, createWriteStream(file));
    return file;
  } catch (err) {
    await rm(file, { force: true });
    throw err;
  }
}
