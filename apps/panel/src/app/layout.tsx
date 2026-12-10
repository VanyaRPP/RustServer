import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Shell } from '@/components/Shell';
import { PanelProvider } from '@/lib/panel';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Rust Panel', template: '%s · Rust Panel' },
  description: 'Локальна панель керування сервером Rust',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="uk">
      <body>
        <PanelProvider>
          <Shell>{children}</Shell>
        </PanelProvider>
      </body>
    </html>
  );
}
