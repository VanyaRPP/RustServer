'use client';

import { useState } from 'react';
import type { PluginFileContent, PluginToolResult } from '@rust-panel/shared';
import { errorMessage, get, post } from '@/lib/api';
import { downloadText } from '@/lib/download';
import { usePanel } from '@/lib/panel';
import { Button } from '../ui';

const LOOTY_URL = 'https://looty.cc/betterloot';
const LOOT_TABLES = 'data/BetterLoot/LootTables.json';
/** Better Loot reports in the server log, not in the RCON reply. */
const RELEVANT_RE = /betterloot|better loot|looty/i;

/** Looty shows the code as a command, "looty Ab12Cd34Ef"; take either form. */
const lootyCode = (text: string) => text.trim().replace(/^looty\s+/i, '');

/** Better Loot: edit loot on looty.cc, apply it by code, back up and restore the loot files. */
export function BetterLootTools({ ready }: { ready: boolean }) {
  const { lines } = usePanel();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Console lines after this id belong to our last command. */
  const [since, setSince] = useState<number | null>(null);
  const [reply, setReply] = useState('');

  const run = async (tool: string, arg?: string) => {
    setBusy(true);
    setError(null);
    setReply('');
    setSince(lines.length ? lines[lines.length - 1].id : 0);
    try {
      const result = await post<PluginToolResult>(`/api/plugins/BetterLoot/tools/${tool}`, arg === undefined ? {} : { arg });
      setReply(result.output.trim());
      if (tool === 'looty-import') setCode('');
    } catch (err) {
      setError(errorMessage(err));
      setSince(null);
    } finally {
      setBusy(false);
    }
  };

  const exportForLooty = async () => {
    setBusy(true);
    setError(null);
    try {
      const file = await get<PluginFileContent>(`/api/plugins/BetterLoot/file?path=${encodeURIComponent(LOOT_TABLES)}`);
      downloadText('LootTables.json', file.content);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const output = since === null ? [] : lines.filter((l) => l.id > since && RELEVANT_RE.test(l.text)).slice(-8);
  // The RCON reply usually repeats the first log line.
  const showReply = reply !== '' && !output.some((l) => l.text.trim() === reply);
  const codeReady = lootyCode(code).length >= 3;

  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-950/40 p-3">
      <p className="text-sm text-zinc-300">Лут — у редакторі Looty</p>
      <ol className="mt-1 list-decimal space-y-1 pl-5 text-xs text-zinc-400">
        <li>
          Завантаж лут свого сервера кнопкою нижче. У{' '}
          <a href={LOOTY_URL} target="_blank" rel="noreferrer" className="text-accent-400 hover:underline">
            looty.cc/betterloot
          </a>{' '}
          натисни Upload → Upload file і вибери цей файл.
        </li>
        <li>Відредагуй лут у Looty.</li>
        <li>
          Натисни в Looty Share і встав сюди отриманий код (можна разом зі словом «looty») — сервер сам завантажить і
          застосує лут. Або натисни Download і імпортуй файл у «Файли плагіна» нижче.
        </li>
      </ol>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button className="!px-2.5 !py-1" disabled={busy} onClick={() => void exportForLooty()}>
          Завантажити LootTables.json для Looty
        </Button>
        <span className="text-xs text-zinc-500">
          Код Looty працює лише в один бік — з Looty на сервер. Створює його сам Looty, коли ділишся налаштуваннями.
        </span>
      </div>

      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run('looty-import', lootyCode(code));
        }}
      >
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="looty Ab12Cd34Ef або просто код"
          aria-label="Код з Looty"
          maxLength={110}
          disabled={!ready}
          className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 font-mono text-sm placeholder:text-zinc-500 focus:border-accent-500 focus:outline-none disabled:opacity-60"
        />
        <Button type="submit" variant="primary" disabled={!ready || busy || !codeReady}>
          Застосувати
        </Button>
      </form>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button className="!px-2.5 !py-1" disabled={!ready || busy} onClick={() => void run('backup')}>
          Резервна копія луту
        </Button>
        <Button
          className="!px-2.5 !py-1"
          disabled={!ready || busy}
          onClick={() => {
            if (window.confirm('Повернути лут з останньої резервної копії Better Loot? Поточні таблиці буде замінено.')) {
              void run('restore');
            }
          }}
        >
          Відновити з копії
        </Button>
        <span className="text-xs text-zinc-500">Better Loot тримає одну копію (*.json.bak), кожна нова її замінює.</span>
      </div>

      {!ready && (
        <p className="mt-2 text-xs text-amber-200">Ці дії виконуються на запущеному сервері з завантаженим Better Loot.</p>
      )}
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
      {(showReply || output.length > 0) && (
        <div className="mt-2 rounded bg-black/40 p-2 font-mono text-xs leading-5 text-zinc-300">
          {showReply && <p className="whitespace-pre-wrap">{reply}</p>}
          {output.map((l) => (
            <p key={l.id} className="whitespace-pre-wrap">
              {l.text}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
