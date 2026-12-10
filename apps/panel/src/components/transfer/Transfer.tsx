'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExportFile, ImportPreview, ImportResult, TransferManifest } from '@rust-panel/shared';
import { ApiError, del, errorFrom, get, post } from '@/lib/api';
import { useI18n, type I18n } from '@/lib/i18n';
import { usePanel } from '@/lib/panel';
import type { UiKey } from '@/locales';
import { Button, Card } from '../ui';

const formatSize = (bytes: number, t: I18n['t']) =>
  bytes < 1024 * 1024
    ? t('transfer.size.kb', { size: (bytes / 1024).toFixed(0) })
    : t('transfer.size.mb', { size: (bytes / 1024 / 1024).toFixed(1) });

/** The sentence listing what an import replaces: the world, admins and bans are optional parts of an archive. */
function replacesKey(includes: TransferManifest['includes']): UiKey {
  if (includes.world) return includes.admins ? 'transfer.import.replaces.all' : 'transfer.import.replaces.world';
  return includes.admins ? 'transfer.import.replaces.admins' : 'transfer.import.replaces.basic';
}

/** Uploads with progress (fetch cannot report upload progress). Rejects with an ApiError, like the other calls. */
function uploadZip(file: File, onProgress: (share: number) => void): Promise<ImportPreview> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/transfer/import');
    xhr.setRequestHeader('Content-Type', 'application/zip');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = async () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          return resolve(JSON.parse(xhr.responseText) as ImportPreview);
        } catch {
          // An answer that is not the API's (a proxy's page, say): report it rather than wait forever.
          return reject(new ApiError('', xhr.status));
        }
      }
      reject(await errorFrom(xhr.status, () => JSON.parse(xhr.responseText)));
    };
    xhr.onerror = () => reject(new ApiError('', 0));
    xhr.send(file);
  });
}

function ExportCard() {
  const { t, error: errorText, formatDateTime } = useI18n();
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
      setError(errorText(err));
    }
  }, [errorText]);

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
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (name: string) => {
    try {
      await del(`/api/transfer/exports/${encodeURIComponent(name)}`);
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  };

  const running = status?.server.state === 'running';

  return (
    <Card title={t('transfer.export.title')}>
      <p className="text-sm text-zinc-400">{t('transfer.export.intro')}</p>
      <div className="mt-3 space-y-1.5 text-sm text-zinc-300">
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={world} onChange={(e) => setWorld(e.target.checked)} />
          <span>
            {t('transfer.export.world')}
            <span className="block text-xs text-zinc-500">
              {t('transfer.export.worldHint')}
              {running && ` ${t('transfer.export.worldRunning')}`}
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={admins} onChange={(e) => setAdmins(e.target.checked)} />
          <span>
            {t('transfer.export.admins')}
            <span className="block text-xs text-zinc-500">{t('transfer.export.adminsHint')}</span>
          </span>
        </label>
      </div>
      <Button className="mt-3" variant="primary" disabled={busy} onClick={() => void create()}>
        {busy ? t('transfer.export.creating') : t('transfer.export.create')}
      </Button>

      {files && files.length > 0 && (
        <ul className="mt-4 divide-y divide-zinc-800 rounded-md border border-zinc-800">
          {files.map((f) => (
            <li key={f.name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <p className="font-mono text-xs break-all text-zinc-200">{f.name}</p>
                <p className="text-xs text-zinc-500">
                  {formatSize(f.size, t)} · {formatDateTime(f.createdAt)}
                </p>
              </div>
              <div className="flex gap-1.5">
                <a
                  href={`/api/transfer/exports/${encodeURIComponent(f.name)}`}
                  download={f.name}
                  className="rounded-md bg-accent-500 px-2.5 py-1 text-sm font-medium text-white hover:bg-accent-400"
                >
                  {t('transfer.export.download')}
                </a>
                <Button className="!px-2.5 !py-1" onClick={() => void remove(f.name)}>
                  {t('common.delete')}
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
  const { t, plural, error: errorText, formatDateTime } = useI18n();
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
      setError(errorText(err));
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
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    if (preview) await del(`/api/transfer/import/${preview.id}`).catch(() => null);
    setPreview(null);
  };

  const m = preview?.manifest;
  const yesNo = (value: boolean) => t(value ? 'transfer.import.yes' : 'transfer.import.no');

  return (
    <Card title={t('transfer.import.title')}>
      <p className="text-sm text-zinc-400">{t('transfer.import.intro')}</p>
      <input
        ref={picker}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      <Button className="mt-3" disabled={progress !== null || busy} onClick={() => picker.current?.click()}>
        {progress !== null
          ? t('transfer.import.uploading', { percent: Math.round(progress * 100) })
          : t('transfer.import.choose')}
      </Button>

      {m && preview && (
        <div className="mt-4 rounded-md border border-zinc-800 bg-zinc-950/40 p-3 text-sm">
          <p className="font-medium text-zinc-100">{m.server.hostname}</p>
          <ul className="mt-1 space-y-0.5 text-zinc-400">
            <li>
              {plural('transfer.import.map', m.server.maxPlayers, { size: m.server.worldSize, seed: m.server.seed })}
            </li>
            <li>
              {t(m.oxide.wanted ? 'transfer.import.pluginsOxide' : 'transfer.import.plugins', {
                list: m.plugins.length
                  ? m.plugins.map((p) => `${p.title}${p.version ? ` v${p.version}` : ''}`).join(', ')
                  : t('transfer.import.noPlugins'),
              })}
            </li>
            <li>
              {t('transfer.import.includes', { world: yesNo(m.includes.world), admins: yesNo(m.includes.admins) })}
            </li>
            <li className="text-xs text-zinc-500">
              {m.rustBuild
                ? t('transfer.import.createdBuild', { date: formatDateTime(m.createdAt), build: m.rustBuild })
                : t('transfer.import.created', { date: formatDateTime(m.createdAt) })}
            </li>
          </ul>
          <p className="mt-2 text-xs text-amber-200">
            {t(replacesKey(m.includes))} {t('transfer.import.backupNote')}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="primary" disabled={busy || blocked} onClick={() => void apply()}>
              {busy ? t('transfer.import.applying') : t('transfer.import.apply')}
            </Button>
            <Button disabled={busy} onClick={() => void discard()}>
              {t('common.cancel')}
            </Button>
            {blocked && <span className="text-sm text-zinc-400">{t('transfer.import.stopFirst')}</span>}
          </div>
        </div>
      )}

      {result && (
        <div className="mt-4 rounded-md border border-emerald-900 bg-emerald-950/30 p-3 text-sm text-emerald-200">
          <p>{t('transfer.result.done', { backup: result.backup })}</p>
          <p className="mt-1 text-emerald-300/80">
            {!result.serverInstalled
              ? t('transfer.result.install')
              : result.installingOxide
                ? t('transfer.result.oxide')
                : t('transfer.result.start')}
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
