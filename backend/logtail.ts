import { open, stat } from 'node:fs/promises';
import { StringDecoder } from 'node:string_decoder';

const CHUNK_BYTES = 1 << 20;

export interface LogTailOptions {
  intervalMs?: number;
  /** Skip what the file already holds and follow only what is written after start(). */
  fromEnd?: boolean;
}

/**
 * Follows a growing text file, like `tail -f`, by polling its size.
 * If the file shrinks (it was recreated), reading restarts from the beginning.
 */
export class LogTail {
  private offset = 0;
  private partial = '';
  private decoder = new StringDecoder('utf8');
  private timer: ReturnType<typeof setInterval> | null = null;
  private reading: Promise<void> | null = null;
  private skipExisting: boolean;
  private readonly intervalMs: number;

  constructor(
    private readonly file: string,
    private readonly onLine: (line: string) => void,
    options: LogTailOptions = {},
  ) {
    this.intervalMs = options.intervalMs ?? 500;
    this.skipExisting = options.fromEnd ?? false;
  }

  /** Resolves once the starting position is known. */
  start(): Promise<void> {
    this.timer ??= setInterval(() => void this.poll(), this.intervalMs);
    return this.poll();
  }

  /** Reads what is left, emits a trailing unterminated line, and stops. */
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.poll();
    const rest = this.partial + this.decoder.end();
    this.partial = '';
    if (rest) this.onLine(rest);
  }

  private poll(): Promise<void> {
    this.reading ??= this.readNew().finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  private async readNew(): Promise<void> {
    let size: number;
    try {
      size = (await stat(this.file)).size;
    } catch {
      // Not created yet: once it appears, all of it is new.
      this.skipExisting = false;
      return;
    }

    if (this.skipExisting) {
      this.skipExisting = false;
      this.offset = size;
      return;
    }

    if (size < this.offset) {
      this.offset = 0;
      this.partial = '';
      this.decoder = new StringDecoder('utf8');
    }
    if (size === this.offset) return;

    const handle = await open(this.file, 'r').catch(() => null);
    if (!handle) return;
    try {
      const buffer = Buffer.alloc(Math.min(CHUNK_BYTES, size - this.offset));
      while (this.offset < size) {
        const length = Math.min(buffer.length, size - this.offset);
        const { bytesRead } = await handle.read(buffer, 0, length, this.offset);
        if (bytesRead === 0) break;
        this.offset += bytesRead;

        const parts = (this.partial + this.decoder.write(buffer.subarray(0, bytesRead))).split(/\r?\n/);
        this.partial = parts.pop() ?? '';
        for (const part of parts) this.onLine(part);
      }
    } finally {
      await handle.close();
    }
  }
}
