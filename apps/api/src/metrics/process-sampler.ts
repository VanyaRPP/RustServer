import { spawn, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { IS_WINDOWS } from '../platform';

/** CPU time the process has used so far and the memory it holds now. */
export interface ProcessUsage {
  cpuMs: number;
  memBytes: number;
}

/**
 * Reads another process's CPU time and memory. Node has no call for that, so:
 * - Windows: one PowerShell kept running, printing "cpu-ms working-set" every few seconds (starting
 *   PowerShell for each reading would cost more than the reading);
 * - Linux: /proc/<pid>/stat and /proc/<pid>/status.
 */
export class ProcessSampler {
  private child: ChildProcess | null = null;
  private latest: ProcessUsage | null = null;
  private buffer = '';

  constructor(private readonly pid: number) {
    if (IS_WINDOWS) this.startPowerShell();
  }

  async read(): Promise<ProcessUsage | null> {
    return IS_WINDOWS ? this.latest : readProc(this.pid);
  }

  stop(): void {
    this.child?.kill();
    this.child = null;
  }

  private startPowerShell(): void {
    // The PID is a number from the panel's own records: nothing typed by anyone ends up here.
    const script = [
      `$p = Get-Process -Id ${Math.trunc(this.pid)} -ErrorAction Stop`,
      'while ($true) {',
      '  $p.Refresh()',
      '  if ($p.HasExited) { break }',
      "  [Console]::Out.WriteLine(('{0} {1}' -f [int64]$p.TotalProcessorTime.TotalMilliseconds, $p.WorkingSet64))",
      '  [Console]::Out.Flush()',
      '  Start-Sleep -Seconds 5',
      '}',
    ].join('\n');
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    child.stdout!.setEncoding('utf8').on('data', (chunk: string) => {
      this.buffer += chunk;
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() ?? '';
      for (const line of lines) {
        const [cpu, mem] = line.trim().split(' ').map(Number);
        if (Number.isFinite(cpu) && Number.isFinite(mem)) this.latest = { cpuMs: cpu, memBytes: mem };
      }
    });
    child.on('error', () => (this.child = null));
    child.on('exit', () => (this.child = null));
    this.child = child;
  }
}

/** Linux: utime + stime from /proc/<pid>/stat (in clock ticks, 100 a second), VmRSS from /proc/<pid>/status. */
async function readProc(pid: number): Promise<ProcessUsage | null> {
  try {
    const stat = await readFile(`/proc/${pid}/stat`, 'utf8');
    // Fields after the name, which is in brackets and may contain spaces: state is the 3rd field.
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    const ticks = Number(fields[11]) + Number(fields[12]);
    const status = await readFile(`/proc/${pid}/status`, 'utf8');
    const rssKb = Number(/^VmRSS:\s+(\d+)/m.exec(status)?.[1] ?? NaN);
    if (!Number.isFinite(ticks) || !Number.isFinite(rssKb)) return null;
    return { cpuMs: ticks * 10, memBytes: rssKb * 1024 };
  } catch {
    return null;
  }
}
