// Client for Rust's WebRCON: a WebSocket at ws://host:port/password that takes
// {Identifier, Message, Name} and answers with the same Identifier.

interface RconMessage {
  Message?: string;
  Identifier?: number;
  Type?: string;
}

interface Pending {
  resolve: (output: string) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class RconClient {
  private ws: WebSocket | null = null;
  private nextId = 1000;
  private readonly pending = new Map<number, Pending>();
  connected = false;

  constructor(
    private readonly url: string,
    /** Called when an open connection drops (not when close() is called). */
    private readonly onDisconnect: () => void,
  ) {}

  connect(timeoutMs = 5000): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('connection timed out'));
      }, timeoutMs);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        this.connected = true;
        resolve();
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('could not connect'));
      });
      ws.addEventListener('close', () => {
        clearTimeout(timer);
        const wasConnected = this.connected;
        this.connected = false;
        this.failPending(new Error('the connection to the server was lost'));
        reject(new Error('the connection was closed'));
        if (wasConnected) this.onDisconnect();
      });
      ws.addEventListener('message', (event) => this.onMessage(event.data));
    });
  }

  /** Runs a console command and resolves with its output. */
  command(text: string, timeoutMs = 15_000): Promise<string> {
    const ws = this.ws;
    if (!ws || !this.connected) return Promise.reject(new Error('RCON is not connected'));

    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('the server did not answer in time'));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ Identifier: id, Message: text, Name: 'WebRcon' }));
    });
  }

  /** Sends a command without waiting for an answer (for `quit`). */
  send(text: string): void {
    if (this.ws && this.connected) {
      this.ws.send(JSON.stringify({ Identifier: -1, Message: text, Name: 'WebRcon' }));
    }
  }

  close(): void {
    this.connected = false;
    this.failPending(new Error('the connection was closed'));
    this.ws?.close();
    this.ws = null;
  }

  private onMessage(data: unknown): void {
    if (typeof data !== 'string') return;
    let message: RconMessage;
    try {
      message = JSON.parse(data) as RconMessage;
    } catch {
      return;
    }
    // Everything else (Identifier 0 or -1) is the server's own log, which the panel reads from the log file.
    const pending = message.Identifier !== undefined ? this.pending.get(message.Identifier) : undefined;
    if (!pending) return;
    this.pending.delete(message.Identifier!);
    clearTimeout(pending.timer);
    pending.resolve(message.Message ?? '');
  }

  private failPending(err: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(err);
    }
    this.pending.clear();
  }
}
