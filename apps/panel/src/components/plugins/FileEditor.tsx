'use client';

import { useEffect, useState } from 'react';
import type { PluginFileContent, SaveFileResult } from '@rust-panel/shared';
import { get, put } from '@/lib/api';
import { useI18n, type I18n } from '@/lib/i18n';
import { Button } from '../ui';

/** Above this, a textarea gets sluggish: export the file and use a real editor instead. */
export const MAX_EDIT_BYTES = 1_500_000;

export function savedNotice(t: I18n['t'], result: SaveFileResult): string {
  return (
    (result.reloaded ? t('plugins.editor.savedReloaded') : t('plugins.editor.savedLater')) +
    (result.backup ? ` ${t('plugins.editor.previousVersion', { path: result.backup })}` : '')
  );
}

/** Edits one plugin file as JSON text. Checks the JSON before saving. */
export function FileEditor({ name, path, onClose, onSaved }: { name: string; path: string; onClose: () => void; onSaved: () => void }) {
  const { t, error: errorText } = useI18n();
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    get<PluginFileContent>(`/api/plugins/${name}/file?path=${encodeURIComponent(path)}`)
      .then((file) => {
        if (!alive) return;
        setText(file.content);
        setSaved(file.content);
      })
      .catch((err) => alive && setError(errorText(err)));
    return () => {
      alive = false;
    };
    // `errorText` is left out on purpose: loading again on a language change would drop unsaved edits.
  }, [name, path]);

  const save = async () => {
    if (text === null) return;
    try {
      JSON.parse(text);
    } catch (err) {
      setError(t('plugins.editor.invalidJson', { error: errorText(err) }));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await put<SaveFileResult>(`/api/plugins/${name}/file`, { path, content: text });
      setSaved(text);
      setNotice(savedNotice(t, result));
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const dirty = text !== null && text !== saved;

  return (
    <div className="mt-2 rounded-md border border-zinc-800 bg-zinc-950/60 p-3">
      {text === null ? (
        <p className="text-sm text-zinc-400">{error ?? t('common.loading')}</p>
      ) : (
        <>
          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setNotice(null);
              // "Not valid JSON" was about the text before this edit.
              setError(null);
            }}
            spellCheck={false}
            aria-label={t('plugins.editor.contentLabel', { path })}
            rows={16}
            className="w-full resize-y rounded-md border border-zinc-700 bg-zinc-950 p-3 font-mono text-xs leading-5 focus:border-accent-500 focus:outline-none"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button variant="primary" disabled={busy || !dirty} onClick={save}>
              {t('common.save')}
            </Button>
            <Button disabled={busy} onClick={onClose}>
              {t('plugins.editor.close')}
            </Button>
            {notice && <span className="text-sm text-emerald-300">{notice}</span>}
            {dirty && !notice && <span className="text-sm text-zinc-400">{t('plugins.editor.unsaved')}</span>}
          </div>
          {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
        </>
      )}
    </div>
  );
}
