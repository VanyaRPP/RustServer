import path from 'node:path';
import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

// The API that `next dev` forwards /api/* to.
const API_URL = process.env.PANEL_API_URL ?? 'http://127.0.0.1:3000';

export default function nextConfig(phase: string): NextConfig {
  const base: NextConfig = {
    // npm workspaces: dependencies are installed at the repository root.
    turbopack: { root: path.join(__dirname, '..', '..') },
  };

  if (phase === PHASE_DEVELOPMENT_SERVER) {
    // Rewrites do not work with a static export, so they exist only in development.
    return {
      ...base,
      async rewrites() {
        return [{ source: '/api/:path*', destination: `${API_URL}/api/:path*` }];
      },
    };
  }

  // Production: plain HTML/JS in out/, served by the API (one process).
  // /console is written as out/console/index.html.
  return { ...base, output: 'export', trailingSlash: true };
}
