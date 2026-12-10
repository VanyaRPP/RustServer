const ANSI_RE = /\x1b\[[0-9;]*m/g;
const ANSI_RESET = '\x1b[0m';
const WINDOW = 64;

/**
 * Rust writes most messages to its log twice: once plain and once wrapped in
 * ANSI colours, sometimes glued to the next plain line. Passes each message on once.
 */
export class LogDeduper {
  private recent: { text: string; colored: boolean }[] = [];

  constructor(private readonly emit: (text: string) => void) {}

  push(raw: string): void {
    for (const piece of raw.split(ANSI_RESET)) {
      const colored = piece.includes('\x1b[');
      const text = piece.replace(ANSI_RE, '').trimEnd();
      // Unity adds a "(Filename: ... Line: ...)" line after many messages.
      if (!text || text.startsWith('(Filename:')) continue;

      const twin = this.recent.findIndex((r) => r.text === text && r.colored !== colored);
      if (twin !== -1) {
        this.recent.splice(twin, 1);
        continue;
      }
      this.recent.push({ text, colored });
      if (this.recent.length > WINDOW) this.recent.shift();
      this.emit(text);
    }
  }
}
