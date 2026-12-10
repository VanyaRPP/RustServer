'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PluginFile, PluginFileContent, SaveFileResult } from '@rust-panel/shared';
import { get, put } from '@/lib/api';
import { downloadText } from '@/lib/download';
import { useI18n, type I18n } from '@/lib/i18n';
import { Button } from '../ui';
import { FileEditor, MAX_EDIT_BYTES, savedNotice } from './FileEditor';

const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1);

function formatSize(t: I18n['t'], bytes: number): string {
  if (bytes < 1024) return `${bytes} ${t('plugins.files.unit.b')}`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ${t('plugins.files.unit.kb')}`;
  return `${(bytes / 1024 / 1024).toFixed(1)} ${t('plugins.files.unit.mb')}`;
}

/**
 * Where an imported file goes: the existing file with the same name, or else
 * the plugin's data folder (so files saved from an editor such as Looty land
 * where the plugin reads them).
 */
function importTarget(name: string, fileName: string, files: PluginFile[]): string {
  const same = files.filter((f) => basename(f.path) === fileName);
  if (same.length === 1) return same[0].path;
  return `data/${name}/${fileName}`;
}

/** A plugin's config and data files: edit, export (download) and import (upload). */
export function PluginFiles({ name }: { name: string }) {
  const { t, error: errorText, formatDateTime } = useI18n();
  const [files, setFiles] = useState<PluginFile[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setFiles(await get<PluginFile[]>(`/api/plugins/${name}/files`));
    } catch (err) {
      setError(errorText(err));
    }
  }, [name, errorText]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportFile = async (path: string) => {
    setError(null);
    try {
      const file = await get<PluginFileContent>(`/api/plugins/${name}/file?path=${encodeURIComponent(path)}`);
      downloadText(basename(path), file.content);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const importFiles = async (picked: FileList | null) => {
    if (!picked?.length || !files) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const done: string[] = [];
    try {
      for (const file of Array.from(picked)) {
        const content = await file.text();
        try {
          JSON.parse(content);
        } catch (err) {
          throw new Error(t('plugins.files.invalidJson', { file: file.name, error: errorText(err) }));
        }
        const target = importTarget(name, file.name, files);
        const result = await put<SaveFileResult>(`/api/plugins/${name}/file`, { path: target, content });
        done.push(`${file.name} → ${target}. ${savedNotice(t, result)}`);
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      if (done.length) setNotice(done.join(' '));
      setBusy(false);
      if (picker.current) picker.current.value = '';
      void load();
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-zinc-300">{t('plugins.files.title')}</p>
        <div className="flex items-center gap-2">
          <input
            ref={picker}
            type="file"
            accept=".json,application/json"
            multiple
            className="hidden"
            onChange={(e) => void importFiles(e.target.files)}
          />
          <Button className="!px-2.5 !py-1" disabled={busy || !files} onClick={() => picker.current?.click()}>
            {busy ? t('plugins.files.importing') : t('plugins.files.import')}
          </Button>
        </div>
      </div>
      <p className="mt-1 text-xs text-zinc-500">{t('plugins.files.importHint', { name })}</p>

      {files === null ? (
        <p className="mt-2 text-sm text-zinc-400">{error ?? t('common.loading')}</p>
      ) : files.length === 0 ? (
        <p className="mt-2 text-sm text-zinc-400">{t('plugins.files.empty')}</p>
      ) : (
        <ul className="mt-2 divide-y divide-zinc-800 rounded-md border border-zinc-800">
          {files.map((f) => (
            <li key={f.path} className="px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-xs break-all text-zinc-200">{f.path}</p>
                  <p className="text-xs text-zinc-500">
                    {t(`plugins.files.kind.${f.kind}`)} · {formatSize(t, f.size)} · {formatDateTime(f.modifiedAt)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Button
                    className="!px-2.5 !py-1"
                    disabled={busy || f.size > MAX_EDIT_BYTES}
                    title={f.size > MAX_EDIT_BYTES ? t('plugins.files.tooLarge') : undefined}
                    onClick={() => setEditing(editing === f.path ? null : f.path)}
                  >
                    {editing === f.path ? t('plugins.files.hide') : t('plugins.files.edit')}
                  </Button>
                  <Button className="!px-2.5 !py-1" disabled={busy} onClick={() => void exportFile(f.path)}>
                    {t('plugins.files.export')}
                  </Button>
                </div>
              </div>
              {editing === f.path && (
                <FileEditor name={name} path={f.path} onClose={() => setEditing(null)} onSaved={() => void load()} />
              )}
            </li>
          ))}
        </ul>
      )}

      {notice && <p className="mt-2 text-sm text-emerald-300">{notice}</p>}
      {error && files !== null && <p className="mt-2 text-sm text-red-300">{error}</p>}
    </div>
  );
}
