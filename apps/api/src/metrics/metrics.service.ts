import { cpus, freemem, totalmem } from 'node:os';
import { readFile, writeFile } from 'node:fs/promises';
import { Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import type { MetricsPoint, MetricsRange, MetricsSeries } from '@rust-panel/shared';
import { paths } from '../config';
import { ServerService } from '../server/server.service';
import { ProcessSampler } from './process-sampler';

const SAMPLE_MS = 15_000;
const KEEP_MS = 7 * 24 * 3_600_000;
const SAVE_MS = 10 * 60_000;
/** About this many points per chart, whatever the range. */
const POINTS = 240;

const RANGES: Record<MetricsRange, number> = {
  '1h': 3_600_000,
  '6h': 6 * 3_600_000,
  '24h': 24 * 3_600_000,
  '7d': KEEP_MS,
};

/** One reading: [time, cpu system %, cpu server %, mem system bytes, mem server bytes, fps, players]. */
type Sample = [number, number | null, number | null, number | null, number | null, number | null, number | null];

const round = (value: number | null, digits: number) =>
  value === null ? null : Math.round(value * 10 ** digits) / 10 ** digits;

/** The whole computer's CPU use between two calls, from os.cpus() counters (works the same on Windows and Linux). */
function cpuMeter(): () => number | null {
  let last: { idle: number; total: number } | null = null;
  return () => {
    let idle = 0;
    let total = 0;
    for (const cpu of cpus()) {
      const t = cpu.times;
      idle += t.idle;
      total += t.user + t.nice + t.sys + t.idle + t.irq;
    }
    const before = last;
    last = { idle, total };
    if (!before || total <= before.total) return null;
    return 100 * (1 - (idle - before.idle) / (total - before.total));
  };
}

/**
 * CPU and memory of the computer and of the Rust server, the server's FPS and players, every 15
 * seconds, kept for a week in runtime/metrics.json.
 */
@Injectable()
export class MetricsService implements OnModuleInit, OnApplicationShutdown {
  private samples: Sample[] = [];
  private timers: ReturnType<typeof setInterval>[] = [];
  private readonly systemCpu = cpuMeter();
  private sampler: { pid: number; sampler: ProcessSampler; last: { at: number; cpuMs: number } | null } | null = null;

  constructor(private readonly server: ServerService) {}

  async onModuleInit(): Promise<void> {
    try {
      const stored = JSON.parse(await readFile(paths.metrics, 'utf8')) as { samples?: Sample[] };
      const since = Date.now() - KEEP_MS;
      this.samples = (stored.samples ?? []).filter((s) => Array.isArray(s) && s.length === 7 && s[0] >= since);
    } catch {
      // First run.
    }
    this.systemCpu();
    this.timers.push(
      setInterval(() => void this.sample(), SAMPLE_MS),
      setInterval(() => void this.save(), SAVE_MS),
    );
  }

  async onApplicationShutdown(): Promise<void> {
    for (const timer of this.timers) clearInterval(timer);
    this.sampler?.sampler.stop();
    await this.save();
  }

  series(range: MetricsRange): MetricsSeries {
    const span = RANGES[range];
    const now = Date.now();
    const step = Math.max(SAMPLE_MS, Math.ceil(span / POINTS / SAMPLE_MS) * SAMPLE_MS);
    const from = Math.floor((now - span) / step) * step;

    const buckets = new Map<number, Sample[]>();
    for (const s of this.samples) {
      if (s[0] < from) continue;
      const key = Math.floor(s[0] / step) * step;
      const list = buckets.get(key);
      if (list) list.push(s);
      else buckets.set(key, [s]);
    }
    const average = (list: Sample[], i: number) => {
      const values = list.map((s) => s[i]).filter((v): v is number => v !== null);
      return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    };
    const points: MetricsPoint[] = [...buckets.entries()]
      .sort(([a], [b]) => a - b)
      .map(([t, list]) => ({
        t,
        cpuSystem: round(average(list, 1), 1),
        cpuServer: round(average(list, 2), 1),
        memSystem: round(average(list, 3), 0),
        memServer: round(average(list, 4), 0),
        fps: round(average(list, 5), 0),
        players: round(average(list, 6), 1),
      }));
    return { range, step, points, memTotal: totalmem(), cpuCount: cpus().length };
  }

  private async sample(): Promise<void> {
    const now = Date.now();
    const status = this.server.getStatus().server;
    const running = status.state === 'running' && status.pid !== null;

    let cpuServer: number | null = null;
    let memServer: number | null = null;
    if (running) {
      if (this.sampler?.pid !== status.pid) {
        this.sampler?.sampler.stop();
        this.sampler = { pid: status.pid!, sampler: new ProcessSampler(status.pid!), last: null };
      }
      const usage = await this.sampler.sampler.read();
      if (usage) {
        memServer = usage.memBytes;
        const last = this.sampler.last;
        if (last && now > last.at && usage.cpuMs >= last.cpuMs) {
          // Share of the whole computer, as Task Manager shows it.
          cpuServer = Math.min(100, (100 * (usage.cpuMs - last.cpuMs)) / ((now - last.at) * cpus().length));
        }
        this.sampler.last = { at: now, cpuMs: usage.cpuMs };
      }
    } else if (this.sampler) {
      this.sampler.sampler.stop();
      this.sampler = null;
    }

    const info = running ? status.info : null;
    this.samples.push([
      now,
      round(this.systemCpu(), 1),
      round(cpuServer, 1),
      totalmem() - freemem(),
      memServer,
      info ? Math.round(info.fps) : null,
      info ? info.players : null,
    ]);
    const since = now - KEEP_MS;
    if (this.samples[0] && this.samples[0][0] < since) this.samples = this.samples.filter((s) => s[0] >= since);
  }

  private async save(): Promise<void> {
    await writeFile(paths.metrics, JSON.stringify({ samples: this.samples }), 'utf8').catch(() => {});
  }
}
