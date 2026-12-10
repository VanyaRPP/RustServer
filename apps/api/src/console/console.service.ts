import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Injectable } from '@nestjs/common';
import type { ConsoleLine, ConsoleSource } from '@rust-panel/shared';

const MAX_LINES = 2000;

/**
 * The panel console: recent lines for the browser, plus panel-wide events.
 * Events on `events`:
 * - `line` (ConsoleLine): a new console line;
 * - `status`: something in the panel status changed;
 * - `plugin-changed` (name): a plugin was installed, updated or removed.
 */
@Injectable()
export class ConsoleService {
  /** Identifies this run of the panel, so browsers can tell a restart from a reconnect. */
  readonly bootId = randomUUID().slice(0, 8);
  readonly events = new EventEmitter();
  private readonly lines: ConsoleLine[] = [];
  private nextId = 1;

  constructor() {
    this.events.setMaxListeners(0);
  }

  write(source: ConsoleSource, text: string): void {
    const line: ConsoleLine = { id: this.nextId++, ts: new Date().toISOString(), source, text };
    this.lines.push(line);
    if (this.lines.length > MAX_LINES) this.lines.splice(0, this.lines.length - MAX_LINES);
    this.events.emit('line', line);
  }

  /** Lines newer than `id`; all buffered lines for 0. */
  linesAfter(id: number): ConsoleLine[] {
    return id <= 0 ? [...this.lines] : this.lines.filter((line) => line.id > id);
  }

  statusChanged(): void {
    this.events.emit('status');
  }
}
