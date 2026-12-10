import path from 'node:path';

// What differs between the systems the panel runs on, in one place. Rust Dedicated Server has
// builds for Windows and Linux only; anything that is not Windows is treated as Linux here, and
// `SUPPORTED` is what stops an install on the rest (macOS has no server build).

export const IS_WINDOWS = process.platform === 'win32';
export const SUPPORTED = IS_WINDOWS || process.platform === 'linux';

interface Platform {
  /** Official SteamCMD download. */
  steamcmdUrl: string;
  /** What starts SteamCMD, inside its folder. */
  steamcmdBin: string;
  /**
   * SteamCMD's own console log, inside its folder. Its output arrives in bursts when it is not
   * a terminal, on both systems, so this file is the only live progress there is.
   */
  steamcmdConsoleLog: string;
  /** The server's executable, inside its folder. */
  rustBin: string;
  /** The Oxide build for this system, as named in Oxide's GitHub releases. */
  oxideAsset: string;
}

const windows: Platform = {
  steamcmdUrl: 'https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip',
  steamcmdBin: 'steamcmd.exe',
  steamcmdConsoleLog: path.join('logs', 'console_log.txt'),
  rustBin: 'RustDedicated.exe',
  oxideAsset: 'Oxide.Rust.zip',
};

const linux: Platform = {
  steamcmdUrl: 'https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz',
  // A bash script that runs linux32/steamcmd, a 32-bit program: it needs the system's 32-bit libraries.
  steamcmdBin: 'steamcmd.sh',
  steamcmdConsoleLog: path.join('linux32', 'logs', 'console_log.txt'),
  rustBin: 'RustDedicated',
  oxideAsset: 'Oxide.Rust-linux.zip',
};

export const platform: Platform = IS_WINDOWS ? windows : linux;

/** Environment for the server process. On Linux it must be told where its own native libraries are. */
export function rustEnv(rustDir: string): NodeJS.ProcessEnv {
  if (IS_WINDOWS) return process.env;
  const own = path.join(rustDir, 'RustDedicated_Data', 'Plugins', 'x86_64');
  const inherited = process.env.LD_LIBRARY_PATH;
  return { ...process.env, LD_LIBRARY_PATH: inherited ? `${own}:${inherited}` : own };
}
