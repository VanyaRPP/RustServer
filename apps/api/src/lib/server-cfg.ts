import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Rust keeps bans and roles in <identity>/cfg/bans.cfg and users.cfg, as console
// commands it runs at startup:
//   banid 76561198000000000 "Name" "Reason" 1809823473   (expiry: unix time, -1 = permanent)
//   ownerid 76561198000000000 "Name" "Reason"
//   moderatorid 76561198000000000 "Name" "Reason"
// The server rewrites both files when it saves its config and when it shuts
// down, so edit them only while it is not running.

export type CfgKind = 'banid' | 'ownerid' | 'moderatorid';

export interface CfgEntry {
  kind: CfgKind;
  steamId: string;
  name: string;
  reason: string;
  /** Only for bans: unix seconds, or -1 for permanent. */
  expiry: number;
}

const LINE_RE = /^(banid|ownerid|moderatorid)\s+(\d{17})(?:\s+"([^"]*)")?(?:\s+"([^"]*)")?(?:\s+(-?\d+))?\s*$/;

/**
 * Makes text safe inside a quoted console argument: no quotes, backslashes,
 * semicolons or line breaks that could end the argument or the command.
 */
export function cleanArg(text: string | undefined, maxLength: number): string {
  return (text ?? '')
    .replace(/["\\;\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function cfgDir(serverData: string, identity: string): string {
  return path.join(serverData, identity, 'cfg');
}

export function parseCfg(text: string): CfgEntry[] {
  const entries: CfgEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = LINE_RE.exec(line.trim());
    if (!m) continue;
    entries.push({
      kind: m[1] as CfgKind,
      steamId: m[2],
      name: m[3] ?? '',
      reason: m[4] ?? '',
      expiry: m[5] === undefined ? -1 : Number(m[5]),
    });
  }
  return entries;
}

function formatLine(e: CfgEntry): string {
  const base = `${e.kind} ${e.steamId} "${cleanArg(e.name, 64)}" "${cleanArg(e.reason, 120)}"`;
  return e.kind === 'banid' ? `${base} ${e.expiry}` : base;
}

export async function readCfg(file: string): Promise<CfgEntry[]> {
  try {
    return parseCfg(await readFile(file, 'utf8'));
  } catch {
    return [];
  }
}

/** Rewrites a cfg file through `change`. Lines the parser does not know are kept. */
export async function editCfg(file: string, change: (entries: CfgEntry[]) => CfgEntry[]): Promise<void> {
  let text = '';
  try {
    text = await readFile(file, 'utf8');
  } catch {
    // A new file.
  }
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  const other = lines.filter((line) => !LINE_RE.test(line.trim()));
  const entries = change(parseCfg(text));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, [...other, ...entries.map(formatLine)].join('\n') + '\n', 'utf8');
}
