'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  BackupInfo,
  JobInfo,
  MaintenanceOverview,
  Schedule,
  ScheduleTask,
  WipeKind,
} from '@rust-panel/shared';
import { del, get, post, put } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { usePanel } from '@/lib/panel';
import type { UiKey } from '@/locales';
import { Button, Card, Dot } from '../ui';

const BUSY_MS = 2000;
const IDLE_MS = 15_000;

const inputClass =
  'rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-sm placeholder:text-zinc-600 focus:border-accent-500 focus:outline-none disabled:opacity-60';

const WIPE_KINDS: WipeKind[] = ['map', 'blueprints', 'full'];
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];

type Run = (call: () => Promise<MaintenanceOverview>) => Promise<boolean>;

function useCountdown(until: string | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  return until ? Math.max(0, Math.round((Date.parse(until) - now) / 1000)) : null;
}

function JobCard({ job, run }: { job: JobInfo; run: Run }) {
  const { t, msg, formatTime } = useI18n();
  const left = useCountdown(job.cancellable ? job.actionAt : null);
  const clock = left === null ? null : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  return (
    <Card title={t('maintenance.job.title')}>
      <p className="flex items-center gap-2 text-base font-medium">
        <Dot tone="busy" />
        {t(`maintenance.job.${job.kind}`)}
        {job.scheduled && <span className="text-xs font-normal text-zinc-500">{t('maintenance.job.scheduled')}</span>}
      </p>
      <p className="mt-1 text-sm text-zinc-400">{msg(job.stage)}</p>
      {clock && job.actionAt && (
        <p className="mt-1 text-sm text-zinc-300">
          {t('maintenance.job.startsAt', { time: formatTime(job.actionAt), left: clock })}
        </p>
      )}
      {job.cancellable && (
        <Button className="mt-3" variant="danger" onClick={() => void run(() => post('/api/maintenance/cancel'))}>
          {t('maintenance.job.cancel')}
        </Button>
      )}
    </Card>
  );
}

function ActionsCard({ overview, run }: { overview: MaintenanceOverview; run: Run }) {
  const { t } = useI18n();
  const { status } = usePanel();
  const [warn, setWarn] = useState(true);
  const [wiping, setWiping] = useState(false);
  const [kind, setKind] = useState<WipeKind>('map');
  const [newSeed, setNewSeed] = useState(true);
  const busy = overview.job !== null;
  const state = status?.server.state;
  const running = state === 'running';
  const installed = Boolean(status?.server.installed);
  const players = status?.server.info?.players ?? 0;
  const lead = Math.max(0, ...overview.schedule.warnings.minutes);

  const wipe = async () => {
    if (!window.confirm(t('maintenance.wipe.confirm', { kind: t(`maintenance.wipeKind.${kind}`) }))) return;
    if (await run(() => post('/api/maintenance/wipe', { kind, newSeed, warn }))) setWiping(false);
  };

  return (
    <Card title={t('maintenance.actions.title')}>
      <label className="flex items-center gap-2 text-sm text-zinc-300">
        <input type="checkbox" checked={warn} onChange={(e) => setWarn(e.target.checked)} className="accent-accent-500" />
        {t('maintenance.actions.warn', { minutes: lead })}
      </label>
      <p className="mt-0.5 text-xs text-zinc-500">
        {players > 0 ? t('maintenance.actions.playersOnline', { count: players }) : t('maintenance.actions.nobodyOnline')}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button disabled={busy || !running} onClick={() => void run(() => post('/api/maintenance/restart', { warn }))}>
          {t('maintenance.actions.restart')}
        </Button>
        <Button disabled={busy || !installed} onClick={() => void run(() => post('/api/maintenance/backup'))}>
          {t('maintenance.actions.backup')}
        </Button>
        <Button variant="danger" disabled={busy || !installed} onClick={() => setWiping(!wiping)}>
          {t('maintenance.actions.wipe')}
        </Button>
      </div>

      {wiping && (
        <div className="mt-4 grid gap-3 rounded-md border border-red-900/60 bg-red-950/20 p-3">
          <fieldset className="grid gap-1.5">
            <legend className="mb-1 text-sm text-zinc-200">{t('maintenance.wipe.what')}</legend>
            {WIPE_KINDS.map((k) => (
              <label key={k} className="flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="wipe-kind"
                  checked={kind === k}
                  onChange={() => setKind(k)}
                  className="mt-0.5 accent-accent-500"
                />
                <span>
                  <span className="text-zinc-200">{t(`maintenance.wipeKind.${k}`)}</span>
                  <span className="block text-xs text-zinc-500">{t(`maintenance.wipeKind.${k}Hint`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="flex items-center gap-2 text-sm text-zinc-300">
            <input
              type="checkbox"
              checked={newSeed}
              onChange={(e) => setNewSeed(e.target.checked)}
              className="accent-accent-500"
            />
            {t('maintenance.wipe.newSeed')}
          </label>
          <p className="text-xs text-zinc-500">{t('maintenance.wipe.kept')}</p>
          <div className="flex gap-2">
            <Button variant="danger" disabled={busy} onClick={() => void wipe()}>
              {t('maintenance.wipe.go')}
            </Button>
            <Button onClick={() => setWiping(false)}>{t('common.cancel')}</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function ScheduleCard({ overview, run }: { overview: MaintenanceOverview; run: Run }) {
  const { t, formatDateTime } = useI18n();
  const [form, setForm] = useState<Schedule>(overview.schedule);
  const [known, setKnown] = useState(overview.schedule);
  if (known !== overview.schedule) {
    setKnown(overview.schedule);
    setForm(overview.schedule);
  }
  const [minutesText, setMinutesText] = useState(overview.schedule.warnings.minutes.join(', '));
  const [knownMinutes, setKnownMinutes] = useState(overview.schedule.warnings.minutes);
  if (knownMinutes !== overview.schedule.warnings.minutes) {
    setKnownMinutes(overview.schedule.warnings.minutes);
    setMinutesText(overview.schedule.warnings.minutes.join(', '));
  }

  const minutes = minutesText
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);
  const minutesValid = minutes.every((m) => Number.isInteger(m) && m >= 1 && m <= 60);
  const next = (task: ScheduleTask) =>
    overview.next[task] ? t('maintenance.schedule.next', { time: formatDateTime(overview.next[task]!) }) : null;
  const set = <K extends keyof Schedule>(key: K, value: Partial<Schedule[K]>) =>
    setForm({ ...form, [key]: { ...form[key], ...value } });
  const dirty = JSON.stringify({ ...form, warnings: { ...form.warnings, minutes } }) !== JSON.stringify(overview.schedule);

  const save = () =>
    run(() => put('/api/maintenance/schedule', { ...form, warnings: { ...form.warnings, minutes } }));

  // Plain functions, not components: a component made here would be new on every render and lose focus.
  const toggle = (task: 'restart' | 'updates' | 'backups' | 'wipe', label: UiKey) => (
    <label className="flex items-center gap-2 text-sm font-medium text-zinc-200">
      <input
        type="checkbox"
        checked={form[task].enabled}
        onChange={(e) => set(task, { enabled: e.target.checked })}
        className="accent-accent-500"
      />
      {t(label)}
    </label>
  );
  const nextLine = (task: ScheduleTask) =>
    next(task) ? <p className="text-xs text-emerald-300/80">{next(task)}</p> : null;

  return (
    <Card title={t('maintenance.schedule.title')}>
      <p className="text-sm text-zinc-400">{t('maintenance.schedule.intro')}</p>
      <div className="mt-4 grid gap-5">
        <section className="grid gap-1.5">
          {toggle('restart', 'maintenance.schedule.restart')}
          <div className="flex flex-wrap items-center gap-2 pl-6 text-sm text-zinc-400">
            {t('maintenance.schedule.everyDayAt')}
            <input
              type="time"
              value={form.restart.time}
              onChange={(e) => set('restart', { time: e.target.value })}
              className={inputClass}
            />
          </div>
          <div className="pl-6">{nextLine('restart')}</div>
        </section>

        <section className="grid gap-1.5">
          {toggle('updates', 'maintenance.schedule.updates')}
          <div className="grid gap-1.5 pl-6 text-sm text-zinc-400">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="updates-when"
                checked={form.updates.when === 'asap'}
                onChange={() => set('updates', { when: 'asap' })}
                className="accent-accent-500"
              />
              {t('maintenance.schedule.updatesAsap')}
            </label>
            <label className="flex flex-wrap items-center gap-2">
              <input
                type="radio"
                name="updates-when"
                checked={form.updates.when === 'time'}
                onChange={() => set('updates', { when: 'time' })}
                className="accent-accent-500"
              />
              {t('maintenance.schedule.updatesAt')}
              <input
                type="time"
                value={form.updates.time}
                onChange={(e) => set('updates', { time: e.target.value, when: 'time' })}
                className={inputClass}
              />
            </label>
            <p className="text-xs text-zinc-500">{t('maintenance.schedule.updatesHint')}</p>
            {nextLine('updates')}
          </div>
        </section>

        <section className="grid gap-1.5">
          {toggle('backups', 'maintenance.schedule.backups')}
          <div className="flex flex-wrap items-center gap-2 pl-6 text-sm text-zinc-400">
            {t('maintenance.schedule.backupsEvery')}
            <input
              type="number"
              min={1}
              max={168}
              value={form.backups.everyHours}
              onChange={(e) => set('backups', { everyHours: Number(e.target.value) })}
              className={`${inputClass} w-20`}
            />
            {t('maintenance.schedule.backupsHours')}
            <input
              type="number"
              min={1}
              max={100}
              value={form.backups.keep}
              onChange={(e) => set('backups', { keep: Number(e.target.value) })}
              className={`${inputClass} w-20`}
            />
            {t('maintenance.schedule.backupsKeep')}
          </div>
          <div className="pl-6">{nextLine('backups')}</div>
        </section>

        <section className="grid gap-1.5">
          {toggle('wipe', 'maintenance.schedule.wipe')}
          <div className="grid gap-2 pl-6 text-sm text-zinc-400">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={form.wipe.rule}
                onChange={(e) => set('wipe', { rule: e.target.value as 'monthly' | 'weekly' })}
                className={inputClass}
              >
                <option value="monthly">{t('maintenance.schedule.monthly')}</option>
                <option value="weekly">{t('maintenance.schedule.weekly')}</option>
              </select>
              <select
                value={form.wipe.weekday}
                onChange={(e) => set('wipe', { weekday: Number(e.target.value) })}
                aria-label={t('maintenance.schedule.weekday')}
                className={inputClass}
              >
                {WEEKDAYS.map((d) => (
                  <option key={d} value={d}>
                    {t(`maintenance.weekday.${d}` as UiKey)}
                  </option>
                ))}
              </select>
              {t('maintenance.schedule.at')}
              <input
                type="time"
                value={form.wipe.time}
                onChange={(e) => set('wipe', { time: e.target.value })}
                className={inputClass}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={form.wipe.kind}
                onChange={(e) => set('wipe', { kind: e.target.value as WipeKind })}
                aria-label={t('maintenance.wipe.what')}
                className={inputClass}
              >
                {WIPE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`maintenance.wipeKind.${k}`)}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.wipe.newSeed}
                  onChange={(e) => set('wipe', { newSeed: e.target.checked })}
                  className="accent-accent-500"
                />
                {t('maintenance.wipe.newSeed')}
              </label>
            </div>
            <p className="text-xs text-zinc-500">{t('maintenance.schedule.wipeHint')}</p>
            {nextLine('wipe')}
          </div>
        </section>

        <section className="grid gap-2">
          <h3 className="text-sm font-medium text-zinc-200">{t('maintenance.schedule.warnings')}</h3>
          <label className="grid gap-1 text-xs text-zinc-400">
            {t('maintenance.schedule.warnMinutes')}
            <input
              value={minutesText}
              onChange={(e) => setMinutesText(e.target.value)}
              className={`${inputClass} w-40`}
            />
          </label>
          <label className="grid gap-1 text-xs text-zinc-400">
            {t('maintenance.schedule.restartText')}
            <input
              value={form.warnings.restartText}
              maxLength={120}
              onChange={(e) => set('warnings', { restartText: e.target.value })}
              className={inputClass}
            />
          </label>
          <label className="grid gap-1 text-xs text-zinc-400">
            {t('maintenance.schedule.wipeText')}
            <input
              value={form.warnings.wipeText}
              maxLength={120}
              onChange={(e) => set('warnings', { wipeText: e.target.value })}
              className={inputClass}
            />
          </label>
          <p className="text-xs text-zinc-500">{t('maintenance.schedule.warnHint')}</p>
        </section>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={!dirty || !minutesValid} onClick={() => void save()}>
          {t('common.save')}
        </Button>
        {!minutesValid && <span className="text-sm text-red-300">{t('maintenance.schedule.badMinutes')}</span>}
      </div>
    </Card>
  );
}

function BackupsCard({ overview, run }: { overview: MaintenanceOverview; run: Run }) {
  const { t, formatDateTime } = useI18n();
  const busy = overview.job !== null;
  const mb = (b: BackupInfo) => (b.size / 1024 / 1024).toFixed(b.size >= 10 * 1024 * 1024 ? 0 : 1);

  const restore = (b: BackupInfo) => {
    const warning =
      b.saveVersion !== null && overview.saveVersion !== null && b.saveVersion !== overview.saveVersion
        ? `\n\n${t('maintenance.backups.otherVersion')}`
        : '';
    if (!window.confirm(t('maintenance.backups.confirmRestore', { time: formatDateTime(b.createdAt) }) + warning)) return;
    void run(() => post(`/api/maintenance/backups/${b.name}/restore`));
  };
  const remove = (b: BackupInfo) => {
    if (!window.confirm(t('maintenance.backups.confirmDelete', { time: formatDateTime(b.createdAt) }))) return;
    void run(() => del(`/api/maintenance/backups/${b.name}`));
  };

  return (
    <Card title={t('maintenance.backups.title')}>
      <p className="text-sm text-zinc-400">{t('maintenance.backups.intro')}</p>
      {overview.backups.length === 0 ? (
        <p className="mt-3 text-sm text-zinc-500">{t('maintenance.backups.empty')}</p>
      ) : (
        <ul className="mt-3 divide-y divide-zinc-800">
          {overview.backups.map((b) => (
            <li key={b.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="text-sm text-zinc-200">
                  {formatDateTime(b.createdAt)}{' '}
                  <span className="text-xs text-zinc-500">· {t(`maintenance.backupKind.${b.kind}`)}</span>
                </p>
                <p className="text-xs text-zinc-500">
                  {t('maintenance.backups.details', { size: mb(b) })}
                  {b.worldSize && b.seed ? ` · ${t('maintenance.backups.map', { size: b.worldSize, seed: b.seed })}` : ''}
                  {b.withPlugins ? ` · ${t('maintenance.backups.withPlugins')}` : ''}
                </p>
              </div>
              <div className="flex gap-1.5">
                <Button className="!px-2.5 !py-1" disabled={busy || !b.seed} onClick={() => restore(b)}>
                  {t('maintenance.backups.restore')}
                </Button>
                <Button className="!px-2.5 !py-1" disabled={busy} onClick={() => remove(b)}>
                  {t('common.delete')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function HistoryCard({ overview }: { overview: MaintenanceOverview }) {
  const { t, msg, formatDateTime } = useI18n();
  if (overview.history.length === 0) return null;
  return (
    <Card title={t('maintenance.history.title')}>
      <ul className="grid gap-1 text-sm">
        {overview.history.slice(0, 12).map((h, i) => (
          <li key={`${h.at}-${i}`} className="flex flex-wrap gap-x-2">
            <span className="text-zinc-500">{formatDateTime(h.at)}</span>
            <span className="text-zinc-200">{t(`maintenance.task.${h.task}`)}</span>
            <span className={h.result === 'failed' ? 'text-red-300' : h.result === 'done' ? 'text-emerald-300' : 'text-zinc-400'}>
              {t(`maintenance.result.${h.result}`)}
            </span>
            {h.note && <span className="text-zinc-500">— {msg(h.note)}</span>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Restarts, wipes, backups and the schedule that runs them. */
export function Maintenance() {
  const { t, error: errorText } = useI18n();
  const [overview, setOverview] = useState<MaintenanceOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setOverview(await get<MaintenanceOverview>('/api/maintenance'));
    } catch (err) {
      setError(errorText(err));
    }
  }, [errorText]);

  const busy = overview?.job !== null && overview?.job !== undefined;
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), busy ? BUSY_MS : IDLE_MS);
    return () => clearInterval(timer);
  }, [load, busy]);

  const run: Run = useCallback(
    async (call) => {
      setError(null);
      try {
        setOverview(await call());
        return true;
      } catch (err) {
        setError(errorText(err));
        return false;
      }
    },
    [errorText],
  );

  if (!overview) return <p className="text-sm text-zinc-400">{error ?? t('common.loading')}</p>;

  return (
    <div className="grid max-w-6xl items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="grid gap-4">
        {error && <p className="rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-200">{error}</p>}
        {overview.job && <JobCard job={overview.job} run={run} />}
        <ActionsCard overview={overview} run={run} />
        <ScheduleCard overview={overview} run={run} />
      </div>
      <div className="grid gap-4">
        <BackupsCard overview={overview} run={run} />
        <HistoryCard overview={overview} />
      </div>
    </div>
  );
}
