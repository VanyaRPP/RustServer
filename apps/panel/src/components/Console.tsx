'use client';

import { memo, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { ConsoleLine } from '@rust-panel/shared';
import { post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { usePanel } from '@/lib/panel';
import { Button } from './ui';

const QUICK_COMMANDS = ['status', 'serverinfo', 'server.save'];

function lineColor(line: ConsoleLine): string {
  switch (line.source) {
    case 'panel':
      return 'text-accent-400';
    case 'steamcmd':
      return 'text-zinc-500';
    case 'command':
      return 'text-sky-300';
    case 'reply':
      return 'text-zinc-100';
    case 'server':
      if (/exception|error|failed/i.test(line.text)) return 'text-red-300';
      if (/warning/i.test(line.text)) return 'text-amber-200';
      return 'text-zinc-300';
  }
}

const Line = memo(function Line({ line }: { line: ConsoleLine }) {
  const { msg, formatTime } = useI18n();
  return (
    <div className={`break-words whitespace-pre-wrap ${lineColor(line)}`}>
      <span className="mr-2 text-zinc-600 select-none">{formatTime(line.ts)}</span>
      {/* The panel's own lines carry a message code; server output is shown as is. */}
      {line.code ? msg({ code: line.code, params: line.params, text: line.text }) : line.text}
    </div>
  );
});

function CommandInput({ enabled, placeholder }: { enabled: boolean; placeholder: string }) {
  const { t, error: errorText } = useI18n();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const history = useRef<string[]>([]);
  const position = useRef(-1);
  const inputRef = useRef<HTMLInputElement>(null);

  const send = async (command: string) => {
    if (!command.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await post('/api/console/command', { command });
      if (history.current[0] !== command) history.current.unshift(command);
      position.current = -1;
      setValue('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void send(value);
  };

  // Up/Down walk through earlier commands, like a terminal.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const list = history.current;
    if (event.key === 'ArrowUp' && list.length) {
      event.preventDefault();
      position.current = Math.min(position.current + 1, list.length - 1);
      setValue(list[position.current]);
    } else if (event.key === 'ArrowDown' && position.current >= 0) {
      event.preventDefault();
      position.current -= 1;
      setValue(position.current < 0 ? '' : list[position.current]);
    }
  };

  return (
    <div className="mt-3">
      <form onSubmit={onSubmit} className="flex gap-2">
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          // readOnly rather than disabled while sending: disabling drops the focus.
          disabled={!enabled}
          readOnly={busy}
          placeholder={placeholder}
          aria-label={t('console.inputLabel')}
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm placeholder:text-zinc-500 focus:border-accent-500 focus:outline-none disabled:opacity-60"
        />
        <Button type="submit" variant="primary" disabled={!enabled || busy || !value.trim()}>
          {t('console.send')}
        </Button>
      </form>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-xs text-zinc-500">{t('console.quick')}</span>
        {QUICK_COMMANDS.map((command) => (
          <button
            key={command}
            type="button"
            disabled={!enabled || busy}
            onClick={() => void send(command)}
            className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-300 hover:bg-zinc-700 disabled:opacity-50"
          >
            {command}
          </button>
        ))}
      </div>
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
    </div>
  );
}

export function Console() {
  const { t } = useI18n();
  const { lines, status, clearLines } = usePanel();
  const boxRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  // Follow new lines unless the user scrolled up to read.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box && stickToBottom.current) box.scrollTop = box.scrollHeight;
  }, [lines]);

  const onScroll = () => {
    const box = boxRef.current;
    if (box) stickToBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  };

  const server = status?.server;
  const enabled = server?.state === 'running' && server.rconConnected;
  const placeholder =
    server?.state === 'running'
      ? server.rconConnected
        ? t('console.placeholder.ready')
        : t('console.placeholder.connecting')
      : t('console.placeholder.offline');

  return (
    <div className="max-w-5xl">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm text-zinc-400">{t('console.lines', { count: lines.length })}</p>
        <button
          type="button"
          onClick={clearLines}
          className="rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          {t('console.clear')}
        </button>
      </div>
      <div
        ref={boxRef}
        onScroll={onScroll}
        role="log"
        aria-live="off"
        className="h-[55vh] overflow-y-auto rounded-lg border border-zinc-800 bg-black/50 p-3 font-mono text-xs leading-5 md:h-[calc(100dvh-17rem)]"
      >
        {lines.length === 0 ? (
          <p className="text-zinc-500">{t('console.empty')}</p>
        ) : (
          lines.map((line) => <Line key={line.id} line={line} />)
        )}
      </div>
      <CommandInput enabled={enabled} placeholder={placeholder} />
    </div>
  );
}
