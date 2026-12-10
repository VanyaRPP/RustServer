import type { Schedule, WipeKind } from '@rust-panel/shared';

// The schedule's settings and the times it runs at. Times are the computer's local time.

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const WIPE_KINDS: WipeKind[] = ['map', 'blueprints', 'full'];
/** How late a task may still start, e.g. after the computer woke up. Later than that, it waits for the next time. */
export const GRACE_MS = 10 * 60_000;

export function defaultSchedule(): Schedule {
  return {
    restart: { enabled: false, time: '06:00' },
    updates: { enabled: false, when: 'asap', time: '05:00' },
    backups: { enabled: false, everyHours: 6, keep: 10 },
    wipe: { enabled: false, rule: 'monthly', weekday: 4, time: '20:00', kind: 'map', newSeed: true },
    warnings: {
      minutes: [10, 5, 1],
      restartText: 'The server restarts in {minutes} min.',
      wipeText: 'Wipe in {minutes} min: a new map is coming!',
    },
  };
}

const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const time = (v: unknown, fallback: string) => (typeof v === 'string' && TIME_RE.test(v) ? v : fallback);
const int = (v: unknown, min: number, max: number, fallback: number) =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : fallback;
/** Chat text: no quotes or line breaks (they would end the console argument), at most 120 characters. */
export const chatText = (v: unknown, fallback: string) =>
  typeof v === 'string' && v.trim() ? v.replace(/["\r\n]/g, ' ').trim().slice(0, 120) : fallback;

/** Anything from schedule.json or the panel, each value checked; what does not fit keeps `base`. */
export function sanitizeSchedule(input: unknown, base: Schedule = defaultSchedule()): Schedule {
  const s = (input && typeof input === 'object' ? input : {}) as Partial<Record<keyof Schedule, Record<string, unknown>>>;
  const r = s.restart ?? {};
  const u = s.updates ?? {};
  const b = s.backups ?? {};
  const w = s.wipe ?? {};
  const n = s.warnings ?? {};
  const minutes = Array.isArray(n.minutes)
    ? [...new Set(n.minutes.filter((m): m is number => Number.isInteger(m) && m >= 1 && m <= 60))].sort((x, y) => y - x).slice(0, 5)
    : base.warnings.minutes;
  return {
    restart: { enabled: bool(r.enabled, base.restart.enabled), time: time(r.time, base.restart.time) },
    updates: {
      enabled: bool(u.enabled, base.updates.enabled),
      when: u.when === 'asap' || u.when === 'time' ? u.when : base.updates.when,
      time: time(u.time, base.updates.time),
    },
    backups: {
      enabled: bool(b.enabled, base.backups.enabled),
      everyHours: int(b.everyHours, 1, 168, base.backups.everyHours),
      keep: int(b.keep, 1, 100, base.backups.keep),
    },
    wipe: {
      enabled: bool(w.enabled, base.wipe.enabled),
      rule: w.rule === 'monthly' || w.rule === 'weekly' ? w.rule : base.wipe.rule,
      weekday: int(w.weekday, 0, 6, base.wipe.weekday),
      time: time(w.time, base.wipe.time),
      kind: WIPE_KINDS.includes(w.kind as WipeKind) ? (w.kind as WipeKind) : base.wipe.kind,
      newSeed: bool(w.newSeed, base.wipe.newSeed),
    },
    warnings: {
      minutes,
      restartText: chatText(n.restartText, base.warnings.restartText),
      wipeText: chatText(n.wipeText, base.warnings.wipeText),
    },
  };
}

/** `day` at "HH:MM", local time. */
export function at(day: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, 0, 0);
}

const addDays = (day: Date, days: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + days);

/** The first `weekday` (0 = Sunday) of the month that `day` is in. */
function firstWeekdayOfMonth(day: Date, weekday: number): Date {
  const first = new Date(day.getFullYear(), day.getMonth(), 1);
  return addDays(first, (weekday - first.getDay() + 7) % 7);
}

/** Daily occurrences around `now`: yesterday's, today's and tomorrow's. */
export function dailyAround(now: Date, hhmm: string): Date[] {
  return [-1, 0, 1].map((d) => at(addDays(now, d), hhmm));
}

/** Wipe occurrences around `now`: this period's, the one before and the next. */
export function wipesAround(now: Date, wipe: Schedule['wipe']): Date[] {
  if (wipe.rule === 'weekly') {
    const thisWeek = addDays(now, (wipe.weekday - now.getDay() + 7) % 7);
    return [-7, 0, 7].map((d) => at(addDays(thisWeek, d), wipe.time));
  }
  return [-1, 0, 1].map((m) =>
    at(firstWeekdayOfMonth(new Date(now.getFullYear(), now.getMonth() + m, 1), wipe.weekday), wipe.time),
  );
}

/**
 * The occurrence to act on now: one whose warning period has begun (`leadMs` before it) and that
 * is not more than GRACE_MS past, and that has not run yet. Null when none.
 */
export function dueOccurrence(occurrences: Date[], now: Date, leadMs: number, lastRun: Date | null): Date | null {
  return (
    occurrences.find(
      (occ) =>
        now.getTime() >= occ.getTime() - leadMs &&
        now.getTime() <= occ.getTime() + GRACE_MS &&
        (!lastRun || lastRun.getTime() < occ.getTime()),
    ) ?? null
  );
}

/** The next occurrence still ahead (or within its grace period and not run). */
export function nextOccurrence(occurrences: Date[], now: Date, lastRun: Date | null): Date | null {
  return (
    occurrences
      .filter((occ) => occ.getTime() + GRACE_MS > now.getTime() && (!lastRun || lastRun.getTime() < occ.getTime()))
      .sort((a, b) => a.getTime() - b.getTime())[0] ?? null
  );
}
