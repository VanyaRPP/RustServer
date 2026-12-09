import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { ConsoleLine, ConsoleSource } from '../shared/api';

/** Identifies this run of the panel, so browsers can tell a restart from a reconnect. */
export const BOOT_ID = randomUUID().slice(0, 8);

const MAX_LINES = 2000;
const lines: ConsoleLine[] = [];
let nextId = 1;

/**
 * Panel-wide events:
 * - `line` (ConsoleLine): a new console line;
 * - `status`: something in the panel status changed.
 */
export const bus = new EventEmitter();
bus.setMaxListeners(0);

export function consoleLog(source: ConsoleSource, text: string): void {
  const line: ConsoleLine = { id: nextId++, ts: new Date().toISOString(), source, text };
  lines.push(line);
  if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
  bus.emit('line', line);
}

/** Console lines newer than `id`; all buffered lines for 0. */
export function linesAfter(id: number): ConsoleLine[] {
  return id <= 0 ? [...lines] : lines.filter((line) => line.id > id);
}
