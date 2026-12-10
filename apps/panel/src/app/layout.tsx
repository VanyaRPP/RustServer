import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Shell } from '@/components/Shell';
import { I18nProvider } from '@/lib/i18n';
import { PanelProvider } from '@/lib/panel';
import './globals.css';

// No title here: Shell renders <title> itself, in the chosen language.
export const metadata: Metadata = {
  description: 'A local control panel for a Rust game server',
};

// The pages are pre-rendered in English. For a browser that chose another language, keep the page
// hidden for the instant before the panel switches to it, instead of flashing English first.
// I18nProvider shows it again.
const HIDE_UNTIL_TRANSLATED = `try{var l=localStorage.getItem('rust-panel.lang');if(l&&l!=='en')document.documentElement.style.visibility='hidden'}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: HIDE_UNTIL_TRANSLATED }} />
      </head>
      <body>
        <I18nProvider>
          <PanelProvider>
            <Shell>{children}</Shell>
          </PanelProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
