import type { WipeKind } from '@rust-panel/shared';

// What Rust keeps in server/<identity>/ (checked on Rust 2637), sorted by what a wipe removes:
//   proceduralmap.<size>.<seed>.<save version>.sav (+ .sav.1, .sav.2)  the world itself
//   proceduralmap.….map / .navmesh / _occlusion_N.dat / _oceanpatrol_N.dat  caches built from the seed
//   sv.files.N.db, sv.ugc_moderation.N.db      pictures on signs and their moderation
//   player.blueprints.N.db                     blueprints players have learned
//   player.deaths / identities / states, clans, relationship  stats, clans, contacts
// Never touched: cfg/ (admins, bans), player.tokens.db and companion.id (Rust+ pairing),
// serveremoji/, Log.EAC.txt, command_history.

const MAP_RE = /^(proceduralmap\.|sv\.files\.|sv\.ugc_moderation\.)/i;
const BLUEPRINTS_RE = /^player\.blueprints\./i;
const PLAYER_DATA_RE = /^(player\.(deaths|identities|states)\.|clans\.|relationship\.)/i;

/** Rebuilt from the seed when missing: not worth a backup. */
export const CACHE_RE = /\.(map|navmesh)$|_(occlusion|oceanpatrol)_\d+\.dat$/i;
/** Rust's own older copies of the save, and logs. */
const NOT_BACKED_UP_RE = /\.sav\.\d+$|^Log\.EAC\.txt$|^command_history$/i;

/** The files (names in server/<identity>/) a wipe of this kind removes. */
export function wipeFiles(names: string[], kind: WipeKind): string[] {
  return names.filter(
    (name) =>
      MAP_RE.test(name) ||
      (kind !== 'map' && BLUEPRINTS_RE.test(name)) ||
      (kind === 'full' && PLAYER_DATA_RE.test(name)),
  );
}

/** Files worth keeping in a backup of the world (cfg/ is a folder and copied whole). */
export function backupWorthy(name: string): boolean {
  return !CACHE_RE.test(name) && !NOT_BACKED_UP_RE.test(name);
}

/** "proceduralmap.3000.1099601103.291.sav" → its size, seed and save version. */
export function describeSave(name: string): { worldSize: number; seed: number; saveVersion: number } | null {
  const m = /^proceduralmap\.(\d+)\.(\d+)\.(\d+)\.sav$/i.exec(name);
  return m ? { worldSize: Number(m[1]), seed: Number(m[2]), saveVersion: Number(m[3]) } : null;
}
