'use client';

import { useState, type ReactNode } from 'react';
import type { GameRules, SaveGameRulesResult } from '@rust-panel/shared';
import { put } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { UiKey } from '@/locales';
import { Button, Card } from '../ui';

type Toggle = { kind: 'bool'; key: keyof GameRules; label: UiKey; hint?: UiKey };
type NumberField = { kind: 'number'; key: keyof GameRules; label: UiKey; hint?: UiKey; min: number; max: number; step: number };
type TextField = { kind: 'text'; key: keyof GameRules; label: UiKey; hint?: UiKey; placeholder: string };
type Field = Toggle | NumberField | TextField;

// The limits repeat apps/api/src/settings/game-rules.ts, which has the final say.
const SECTIONS: { title: UiKey; fields: Field[] }[] = [
  {
    title: 'settings.rules.world',
    fields: [
      { kind: 'bool', key: 'pve', label: 'settings.rules.pve', hint: 'settings.rules.pveHint' },
      { kind: 'bool', key: 'radiation', label: 'settings.rules.radiation' },
      { kind: 'bool', key: 'events', label: 'settings.rules.events', hint: 'settings.rules.eventsHint' },
      { kind: 'bool', key: 'bradley', label: 'settings.rules.bradley' },
    ],
  },
  {
    title: 'settings.rules.bases',
    fields: [
      { kind: 'bool', key: 'upkeep', label: 'settings.rules.upkeep', hint: 'settings.rules.upkeepHint' },
      { kind: 'number', key: 'decayScale', label: 'settings.rules.decayScale', hint: 'settings.rules.decayScaleHint', min: 0, max: 10, step: 0.1 },
      { kind: 'bool', key: 'stability', label: 'settings.rules.stability', hint: 'settings.rules.stabilityHint' },
    ],
  },
  {
    title: 'settings.rules.players',
    fields: [
      { kind: 'number', key: 'teamSize', label: 'settings.rules.teamSize', hint: 'settings.rules.teamSizeHint', min: 0, max: 128, step: 1 },
      { kind: 'number', key: 'idleKick', label: 'settings.rules.idleKick', hint: 'settings.rules.idleKickHint', min: 0, max: 1440, step: 1 },
      { kind: 'bool', key: 'globalChat', label: 'settings.rules.globalChat', hint: 'settings.rules.globalChatHint' },
      { kind: 'number', key: 'saveInterval', label: 'settings.rules.saveInterval', hint: 'settings.rules.saveIntervalHint', min: 60, max: 3600, step: 60 },
    ],
  },
  {
    title: 'settings.rules.browser',
    fields: [
      { kind: 'text', key: 'headerImage', label: 'settings.rules.headerImage', placeholder: 'https://…/header.jpg' },
      { kind: 'text', key: 'logoImage', label: 'settings.rules.logoImage', placeholder: 'https://…/logo.png' },
      { kind: 'text', key: 'url', label: 'settings.rules.url', placeholder: 'https://discord.gg/…' },
      { kind: 'text', key: 'tags', label: 'settings.rules.tags', hint: 'settings.rules.tagsHint', placeholder: 'monthly,vanilla' },
    ],
  },
];

const inputClass =
  'w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm placeholder:text-zinc-600 focus:border-accent-500 focus:outline-none';

/** Values as typed: numbers stay text until saved, so a half-typed "0." is not lost. */
type Form = Record<keyof GameRules, string | boolean>;

const toForm = (rules: GameRules) =>
  Object.fromEntries(Object.entries(rules).map(([k, v]) => [k, typeof v === 'number' ? String(v) : v])) as Form;

function fromForm(form: Form): Record<string, unknown> {
  const numbers = new Set(SECTIONS.flatMap((s) => s.fields.filter((f) => f.kind === 'number').map((f) => f.key)));
  return Object.fromEntries(
    Object.entries(form).map(([k, v]) => [
      k,
      numbers.has(k as keyof GameRules) ? Number(String(v).replace(',', '.')) : typeof v === 'string' ? v.trim() : v,
    ]),
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-start sm:gap-4">
      <div>
        <p className="text-sm text-zinc-200">{label}</p>
        {hint && <p className="text-xs text-zinc-500">{hint}</p>}
      </div>
      <div>{children}</div>
    </div>
  );
}

/** Rust's own switches for how the game plays: PvE, decay, teams, events, the server browser page. */
export function GameRulesCard({ rules, onSaved }: { rules: GameRules; onSaved: () => void }) {
  const { t, error: errorText } = useI18n();
  const [form, setForm] = useState<Form>(() => toForm(rules));
  const [known, setKnown] = useState(rules);
  // Follow values saved elsewhere (another tab, an import) while nothing is being edited here.
  if (known !== rules) {
    setKnown(rules);
    setForm(toForm(rules));
  }
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SaveGameRulesResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const saved = toForm(rules);
  const dirty = (Object.keys(form) as (keyof GameRules)[]).some((k) => String(form[k]) !== String(saved[k]));

  const save = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await put<SaveGameRulesResult>('/api/settings/game-rules', fromForm(form)));
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t('settings.rules.title')}>
      <p className="text-sm text-zinc-400">{t('settings.rules.intro')}</p>
      <div className="mt-4 grid gap-5">
        {SECTIONS.map((section) => (
          <section key={section.title} className="grid gap-3">
            <h3 className="text-xs font-medium tracking-wide text-zinc-500 uppercase">{t(section.title)}</h3>
            {section.fields.map((field) => {
              const label = t(field.label);
              const hint = field.hint ? t(field.hint) : undefined;
              const value = form[field.key];
              if (field.kind === 'bool') {
                return (
                  <Row key={field.key} label={label} hint={hint}>
                    <label className="flex items-center gap-2 text-sm text-zinc-300">
                      <input
                        type="checkbox"
                        checked={value === true}
                        onChange={(e) => setForm({ ...form, [field.key]: e.target.checked })}
                        className="accent-accent-500"
                      />
                      {value === true ? t('settings.rules.on') : t('settings.rules.off')}
                    </label>
                  </Row>
                );
              }
              return (
                <Row key={field.key} label={label} hint={hint}>
                  <input
                    value={String(value)}
                    onChange={(e) => setForm({ ...form, [field.key]: e.target.value })}
                    aria-label={label}
                    {...(field.kind === 'number'
                      ? { type: 'number', min: field.min, max: field.max, step: field.step, inputMode: 'decimal' as const }
                      : { placeholder: field.placeholder, spellCheck: false })}
                    className={inputClass}
                  />
                </Row>
              );
            })}
          </section>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={busy || !dirty} onClick={() => void save()}>
          {busy ? t('common.saving') : t('common.save')}
        </Button>
        <Button disabled={busy || !dirty} onClick={() => setForm(saved)}>
          {t('settings.form.discard')}
        </Button>
        {result && (
          <span className="text-sm text-emerald-300">
            {result.appliedNow ? t('settings.rules.appliedNow') : t('settings.rules.savedLater')}
          </span>
        )}
      </div>
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
    </Card>
  );
}
