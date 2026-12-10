'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExportFile, ImportPreview, ImportResult } from '@rust-panel/shared';
import { del, errorMessage, get, post } from '@/lib/api';
import { usePanel } from '@/lib/panel';
import { Button, Card } from '../ui';

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} КБ` : `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
const formatTime = (iso: string) => new Date(iso).toLocaleString('uk-UA');

/** Uploads with progress (fetch cannot report upload progress). */
function uploadZip(file: File, onProgress: (share: number) => void): Promise<ImportPreview> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/transfer/import');
    xhr.setRequestHeader('Content-Type', 'application/zip');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(JSON.parse(xhr.responseText) as ImportPreview);
      let message = `Помилка ${xhr.status}`;
      try {
        const data = JSON.parse(xhr.responseText) as { message?: string | string[] };
        if (data.message) message = Array.isArray(data.message) ? data.message.join(' ') : data.message;
      } catch {
        // Keep the status code.
      }
      reject(new Error(message));
    };
    xhr.onerror = () => reject(new Error('Панель не відповідає.'));
    xhr.send(file);
  });
}

function ExportCard() {
  const { status } = usePanel();
  const [files, setFiles] = useState<ExportFile[] | null>(null);
  const [world, setWorld] = useState(false);
  const [admins, setAdmins] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setFiles(await get<ExportFile[]>('/api/transfer/exports'));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await post<ExportFile>('/api/transfer/exports', { world, admins });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (name: string) => {
    try {
      await del(`/api/transfer/exports/${encodeURIComponent(name)}`);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const running = status?.server.state === 'running';

  return (
    <Card title="Експорт для друга">
      <p className="text-sm text-zinc-400">
        Архів з налаштуваннями сервера і плагінами (з їхніми конфігами та даними — наприклад, лутом Better Loot).
        Файли гри (5+ ГБ) у нього не потрапляють — панель друга завантажить їх сама. Пароль RCON і ключ RustMaps
        теж лишаються у тебе.
      </p>
      <div className="mt-3 space-y-1.5 text-sm text-zinc-300">
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={world} onChange={(e) => setWorld(e.target.checked)} />
          <span>
            Світ і прогрес гравців (будівлі, інвентарі, креслення)
            <span className="block text-xs text-zinc-500">
              Займає кілька мегабайт. Перенесеться, лише якщо у друга та сама версія Rust.
              {running && ' Сервер працює — перед експортом панель збереже світ, але найнадійніше зупинити сервер.'}
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={admins} onChange={(e) => setAdmins(e.target.checked)} />
          <span>
            Адміни й бани
            <span className="block text-xs text-zinc-500">Власники, модератори і забанені гравці.</span>
          </span>
        </label>
      </div>
      <Button className="mt-3" variant="primary" disabled={busy} onClick={() => void create()}>
        {busy ? 'Створюю архів…' : 'Створити архів'}
      </Button>

      {files && files.length > 0 && (
        <ul className="mt-4 divide-y divide-zinc-800 rounded-md border border-zinc-800">
          {files.map((f) => (
            <li key={f.name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <p className="font-mono text-xs break-all text-zinc-200">{f.name}</p>
                <p className="text-xs text-zinc-500">
                  {formatSize(f.size)} · {formatTime(f.createdAt)}
                </p>
              </div>
              <div className="flex gap-1.5">
                <a
                  href={`/api/transfer/exports/${encodeURIComponent(f.name)}`}
                  download={f.name}
                  className="rounded-md bg-accent-500 px-2.5 py-1 text-sm font-medium text-white hover:bg-accent-400"
                >
                  Завантажити
                </a>
                <Button className="!px-2.5 !py-1" onClick={() => void remove(f.name)}>
                  Видалити
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
    </Card>
  );
}

function ImportCard() {
  const { status } = usePanel();
  const [progress, setProgress] = useState<number | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const state = status?.server.state;
  const blocked = state === 'running' || state === 'starting' || state === 'stopping' || state === 'installing' || state === 'updating';

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setResult(null);
    setPreview(null);
    setProgress(0);
    try {
      setPreview(await uploadZip(file, setProgress));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProgress(null);
      if (picker.current) picker.current.value = '';
    }
  };

  const apply = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await post<ImportResult>(`/api/transfer/import/${preview.id}/apply`));
      setPreview(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    if (preview) await del(`/api/transfer/import/${preview.id}`).catch(() => null);
    setPreview(null);
  };

  const m = preview?.manifest;

  return (
    <Card title="Імпорт від друга">
      <p className="text-sm text-zinc-400">
        Завантаж архів, який зробив друг. Спершу панель покаже, що в ньому, і нічого не змінить, доки не натиснеш
        «Застосувати».
      </p>
      <input
        ref={picker}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      <Button className="mt-3" disabled={progress !== null || busy} onClick={() => picker.current?.click()}>
        {progress !== null ? `Завантажую… ${Math.round(progress * 100)}%` : 'Вибрати архів'}
      </Button>

      {m && preview && (
        <div className="mt-4 rounded-md border border-zinc-800 bg-zinc-950/40 p-3 text-sm">
          <p className="font-medium text-zinc-100">{m.server.hostname}</p>
          <ul className="mt-1 space-y-0.5 text-zinc-400">
            <li>
              Карта {m.server.worldSize}, сід {m.server.seed}, до {m.server.maxPlayers} гравців
            </li>
            <li>
              Плагіни:{' '}
              {m.plugins.length ? m.plugins.map((p) => `${p.title}${p.version ? ` v${p.version}` : ''}`).join(', ') : 'немає'}
              {m.oxide.wanted ? ' (на Oxide)' : ''}
            </li>
            <li>
              Світ: {m.includes.world ? 'так' : 'ні'} · адміни й бани: {m.includes.admins ? 'так' : 'ні'}
            </li>
            <li className="text-xs text-zinc-500">
              Зроблено {formatTime(m.createdAt)}
              {m.rustBuild ? `, збірка Rust ${m.rustBuild}` : ''}
            </li>
          </ul>
          <p className="mt-2 text-xs text-amber-200">
            Імпорт замінить налаштування сервера, плагіни{m.includes.world ? ', світ' : ''}
            {m.includes.admins ? ', адмінів і бани' : ''}. Усе замінене панель збереже в runtime/backups.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="primary" disabled={busy || blocked} onClick={() => void apply()}>
              {busy ? 'Застосовую…' : 'Застосувати'}
            </Button>
            <Button disabled={busy} onClick={() => void discard()}>
              Скасувати
            </Button>
            {blocked && <span className="text-sm text-zinc-400">Спершу зупини сервер.</span>}
          </div>
        </div>
      )}

      {result && (
        <div className="mt-4 rounded-md border border-emerald-900 bg-emerald-950/30 p-3 text-sm text-emerald-200">
          <p>Сервер імпортовано. Замінене збережено в {result.backup}.</p>
          <p className="mt-1 text-emerald-300/80">
            {!result.serverInstalled
              ? 'Далі: на сторінці «Огляд» натисни «Встановити сервер» — панель завантажить Rust, а потім Oxide.'
              : result.installingOxide
                ? 'Зараз панель встановлює Oxide. Потім запусти сервер на «Огляді».'
                : 'Запусти сервер на сторінці «Огляд».'}
          </p>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
    </Card>
  );
}

export function Transfer() {
  return (
    <div className="grid max-w-3xl gap-4">
      <ExportCard />
      <ImportCard />
    </div>
  );
}
