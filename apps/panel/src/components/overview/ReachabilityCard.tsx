'use client';

import { useEffect, useState, type ReactNode } from 'react';
import type { NetworkCheck } from '@rust-panel/shared';
import { get, post } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Button, Card } from '../ui';

type Tone = 'ok' | 'warn' | 'bad' | 'info';

function Item({ tone, title, children }: { tone: Tone; title: string; children?: ReactNode }) {
  const { t } = useI18n();
  const mark = { ok: '✓', warn: '!', bad: '✕', info: 'i' }[tone];
  const look = {
    ok: 'bg-emerald-950 text-emerald-300 ring-emerald-900',
    warn: 'bg-amber-950 text-amber-300 ring-amber-900',
    bad: 'bg-red-950 text-red-300 ring-red-900',
    info: 'bg-zinc-800 text-zinc-300 ring-zinc-700',
  }[tone];
  return (
    <li className="flex gap-3">
      <span
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold ring-1 ring-inset ${look}`}
        aria-label={t(`network.tone.${tone}`)}
      >
        {mark}
      </span>
      <div className="min-w-0 text-sm">
        <p className="text-zinc-100">{title}</p>
        {children && <div className="mt-0.5 text-zinc-400">{children}</div>}
      </div>
    </li>
  );
}

/** Can friends outside the home network reach the server, and if not, why. */
export function ReachabilityCard() {
  const { t, error: errorText, formatDateTime } = useI18n();
  const [check, setCheck] = useState<NetworkCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void get<{ check: NetworkCheck | null }>('/api/network').then((r) => setCheck(r.check), () => {});
  }, []);

  const run = async (path: string, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError(null);
    try {
      setCheck(await post<NetworkCheck>(path));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const r = check?.router ?? null;
  const firewallRule = check
    ? `New-NetFirewallRule -DisplayName "Rust server" -Direction Inbound -Action Allow -Program "${check.program}"`
    : '';

  return (
    <Card title={t('network.title')} className="sm:col-span-2">
      <p className="text-sm text-zinc-400">{t('network.intro')}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={busy} onClick={() => void run('/api/network/check')}>
          {busy ? t('network.checking') : check ? t('network.checkAgain') : t('network.check')}
        </Button>
        {check && <span className="text-xs text-zinc-500">{t('network.checkedAt', { time: formatDateTime(check.checkedAt) })}</span>}
      </div>
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}

      {check && (
        <ul className="mt-4 grid gap-3">
          <Item tone={check.publicIp ? 'info' : 'warn'} title={check.publicIp ? t('network.publicIp', { ip: check.publicIp }) : t('network.publicIpUnknown')} />

          {!r ? (
            <Item tone="warn" title={t('network.noRouter')}>
              {t('network.noRouterHint', { port: check.port, ip: check.lanIp ?? '…' })}
            </Item>
          ) : (
            <Item tone="info" title={t('network.router', { name: r.name ?? '?' })}>
              {r.externalIp ? t('network.routerOutside', { ip: r.externalIp }) : t('network.routerOutsideUnknown')}
            </Item>
          )}

          {check.cgnat && (
            <Item tone="bad" title={t('network.cgnat')}>
              {t('network.cgnatHint')}
            </Item>
          )}

          {r && (
            <Item
              tone={r.mappedHere ? 'ok' : r.mapping ? 'warn' : check.cgnat ? 'info' : 'bad'}
              title={
                r.mappedHere
                  ? t('network.forwarded', { port: check.port })
                  : r.mapping
                    ? t('network.forwardedElsewhere', { port: check.port, ip: r.mapping.internalClient })
                    : t('network.notForwarded', { port: check.port })
              }
            >
              <div className="mt-1.5 flex flex-wrap gap-2">
                {!r.mappedHere && (
                  <Button
                    className="!px-2.5 !py-1"
                    disabled={busy}
                    onClick={() => void run('/api/network/port/open', t('network.openConfirm', { port: check.port, ip: check.lanIp ?? '' }))}
                  >
                    {t('network.open')}
                  </Button>
                )}
                {r.mapping && (
                  <Button className="!px-2.5 !py-1" disabled={busy} onClick={() => void run('/api/network/port/close')}>
                    {t('network.close')}
                  </Button>
                )}
              </div>
            </Item>
          )}

          <Item
            tone={{ allowed: 'ok', blocked: 'bad', none: 'warn', unknown: 'info' }[check.firewall] as Tone}
            title={t(`network.firewall.${check.firewall}`)}
          >
            {(check.firewall === 'blocked' || check.firewall === 'none') && (
              <>
                {t('network.firewallFix')}
                <code className="mt-1 block rounded bg-zinc-950/70 px-2 py-1 font-mono text-xs break-all text-zinc-300">{firewallRule}</code>
              </>
            )}
          </Item>

          {check.publicIp && !check.cgnat && (
            <Item tone="info" title={t('network.friendsCommand')}>
              <code className="mt-1 block rounded bg-zinc-950/70 px-2 py-1 font-mono text-xs text-zinc-200">
                client.connect {check.publicIp}:{check.port}
              </code>
              {t('network.friendsHint')}
            </Item>
          )}

          {(check.cgnat || !r) && (
            <Item tone="info" title={t('network.vpn')}>
              {t('network.vpnHint')}
            </Item>
          )}
        </ul>
      )}
    </Card>
  );
}
