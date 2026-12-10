'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PluginFile, PluginFileContent, SaveFileResult } from '@rust-panel/shared';
import { errorMessage, get, put } from '@/lib/api';
import { Button } from '../ui';
import { FileEditor, MAX_EDIT_BYTES, savedNotice } from './FileEditor';

const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1);

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}

/** Hands a text file to the browser's download. */
function download(fileName: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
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
      setError(errorMessage(err));
    }
  }, [name]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportFile = async (path: string) => {
    setError(null);
    try {
      const file = await get<PluginFileContent>(`/api/plugins/${name}/file?path=${encodeURIComponent(path)}`);
      download(basename(path), file.content);
    } catch (err) {
      setError(errorMessage(err));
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
          throw new Error(`${file.name}: це не коректний JSON (${errorMessage(err)})`);
        }
        const target = importTarget(name, file.name, files);
        const result = await put<SaveFileResult>(`/api/plugins/${name}/file`, { path: target, content });
        done.push(`${file.name} → ${target}. ${savedNotice(result)}`);
      }
    } catch (err) {
      setError(errorMessage(err));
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
        <p className="text-sm text-zinc-300">Файли плагіна</p>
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
            {busy ? 'Імпортую…' : 'Імпортувати файли'}
          </Button>
        </div>
      </div>
      <p className="mt-1 text-xs text-zinc-500">
        Імпорт замінює файл з такою ж назвою (або кладе його в data/{name}/). Попередня версія зберігається в
        runtime/backups.
      </p>

      {files === null ? (
        <p className="mt-2 text-sm text-zinc-400">{error ?? 'Завантаження…'}</p>
      ) : files.length === 0 ? (
        <p className="mt-2 text-sm text-zinc-400">
          Файлів ще немає. Плагін створює їх під час першого завантаження на запущеному сервері.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-zinc-800 rounded-md border border-zinc-800">
          {files.map((f) => (
            <li key={f.path} className="px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-xs break-all text-zinc-200">{f.path}</p>
                  <p className="text-xs text-zinc-500">
                    {f.kind === 'config' ? 'Налаштування' : 'Дані'} · {formatSize(f.size)} ·{' '}
                    {new Date(f.modifiedAt).toLocaleString('uk-UA')}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Button
                    className="!px-2.5 !py-1"
                    disabled={busy || f.size > MAX_EDIT_BYTES}
                    title={f.size > MAX_EDIT_BYTES ? 'Файл завеликий для редагування тут — експортуй його' : undefined}
                    onClick={() => setEditing(editing === f.path ? null : f.path)}
                  >
                    {editing === f.path ? 'Сховати' : 'Редагувати'}
                  </Button>
                  <Button className="!px-2.5 !py-1" disabled={busy} onClick={() => void exportFile(f.path)}>
                    Експорт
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
