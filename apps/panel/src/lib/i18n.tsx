'use client';

import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { Msg } from '@rust-panel/shared';
import apiEn from '@rust-panel/shared/messages/en.json';
import apiRu from '@rust-panel/shared/messages/ru.json';
import apiUk from '@rust-panel/shared/messages/uk.json';
import { DEFAULT_LANG, LANGS, UI, type Lang, type PluralKey, type UiKey } from '@/locales';
import { ApiError } from './api';

export type Params = Record<string, string | number>;

/** For a text that continues a sentence: "Updating Rust" → "updating Rust" (names keep their capitals). */
export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  /** A panel text: `t('overview.start')`, `t('overview.map.size', { size, seed })`. */
  t: (key: UiKey, params?: Params) => string;
  /** A text that depends on a number; `{count}` is filled in: `plural('players.online', 3)`. */
  plural: (key: PluralKey, count: number, params?: Params) => string;
  /**
   * A text with elements inside. The text marks them with tags and `tags` renders each:
   * "No such page. <link>Back to the overview</link>" + `{ link: (text) => <a href="/">{text}</a> }`.
   */
  rich: (key: UiKey, tags: Record<string, (text: string) => ReactNode>, params?: Params) => ReactNode;
  /** A message from the API (task stage, update error) in the current language. */
  msg: (message: Msg) => string;
  /** What a failed API call says, in the current language. */
  error: (err: unknown) => string;
  /** "10 Dec 2026, 04:26" */
  formatDateTime: (value: string | number | Date) => string;
  /** "04:26:13" */
  formatTime: (value: string | number | Date) => string;
  /** "2 d 3 h", "3 h 5 min", "5 min", "12 s" */
  duration: (totalSec: number) => string;
}

type ApiCode = keyof typeof apiEn;
// The compiler checks here that every language has every API message.
const API: Record<Lang, Record<ApiCode, string>> = { en: apiEn, uk: apiUk, ru: apiRu };

const isApiCode = (code: string | undefined): code is ApiCode => code !== undefined && Object.hasOwn(apiEn, code);

function fill(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in params ? String(params[key]) : whole));
}

/** API messages may get an empty parameter ("Oxide {version} is installed"): tidy the gap it leaves. */
const fillMessage = (template: string, params?: Params) =>
  fill(template, params)
    .replace(/ {2,}/g, ' ')
    .trim();

function renderRich(template: string, tags: Record<string, (text: string) => ReactNode>): ReactNode {
  const parts: ReactNode[] = [];
  const tag = /<(\w+)>(.*?)<\/\1>/g;
  let last = 0;
  for (let match = tag.exec(template); match; match = tag.exec(template)) {
    if (match.index > last) parts.push(template.slice(last, match.index));
    const render = tags[match[1]];
    parts.push(<Fragment key={match.index}>{render ? render(match[2]) : match[2]}</Fragment>);
    last = match.index + match[0].length;
  }
  if (last < template.length) parts.push(template.slice(last));
  return parts;
}

function build(lang: Lang, setLang: (lang: Lang) => void): I18n {
  const ui = UI[lang] as Record<string, string>;
  const api = API[lang];
  const { locale } = LANGS.find((l) => l.code === lang)!;
  const rules = new Intl.PluralRules(locale);

  const t: I18n['t'] = (key, params) => fill(ui[key] ?? key, params);
  const msg: I18n['msg'] = (message) =>
    isApiCode(message.code) ? fillMessage(api[message.code], message.params) : message.text;

  return {
    lang,
    setLang,
    t,
    plural: (key, count, params) =>
      fill(ui[`${key}_${rules.select(count)}`] ?? ui[`${key}_other`] ?? key, { count, ...params }),
    rich: (key, tags, params) => renderRich(fill(ui[key] ?? key, params), tags),
    msg,
    error: (err) => {
      if (err instanceof ApiError) {
        if (isApiCode(err.code)) return fillMessage(api[err.code], err.params);
        if (err.status === 0) return t('common.panelUnreachable');
        return err.message || t('common.httpError', { status: err.status });
      }
      return err instanceof Error ? err.message : String(err);
    },
    formatDateTime: (value) => new Date(value).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }),
    formatTime: (value) => new Date(value).toLocaleTimeString(locale, { hour12: false }),
    duration: (totalSec) => {
      const s = Math.max(0, Math.floor(totalSec));
      const days = Math.floor(s / 86_400);
      const hours = Math.floor((s % 86_400) / 3600);
      const minutes = Math.floor((s % 3600) / 60);
      if (days) return `${days} ${t('common.unit.d')} ${hours} ${t('common.unit.h')}`;
      if (hours) return `${hours} ${t('common.unit.h')} ${minutes} ${t('common.unit.min')}`;
      if (minutes) return `${minutes} ${t('common.unit.min')}`;
      return `${s} ${t('common.unit.s')}`;
    },
  };
}

// The chosen language lives in localStorage, so every tab and the next visit use it.
const STORAGE_KEY = 'rust-panel.lang';
const listeners = new Set<() => void>();
/** Used when the browser blocks localStorage: the choice then lasts until the page is closed. */
let remembered: Lang = DEFAULT_LANG;

const isLang = (value: unknown): value is Lang => LANGS.some((l) => l.code === value);

function storedLang(): Lang {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return isLang(value) ? value : DEFAULT_LANG;
  } catch {
    return remembered;
  }
}

function saveLang(lang: Lang): void {
  remembered = lang;
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Blocked: `remembered` holds it.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

const I18nContext = createContext<I18n>(build(DEFAULT_LANG, saveLang));

/**
 * Gives the panel its language. The pages are pre-rendered in English (the default), and a
 * browser with another choice saved switches right after loading.
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const lang = useSyncExternalStore(subscribe, storedLang, () => DEFAULT_LANG);
  const value = useMemo(() => build(lang, saveLang), [lang]);

  useEffect(() => {
    document.documentElement.lang = lang;
    // The layout's inline script hides the pre-rendered English page for other languages.
    document.documentElement.style.visibility = '';
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}
