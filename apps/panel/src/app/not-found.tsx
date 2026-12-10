'use client';

import Link from 'next/link';
import { useI18n } from '@/lib/i18n';

export default function NotFound() {
  const { t, rich } = useI18n();
  return (
    <div className="max-w-xl">
      <h1 className="mb-2 text-xl font-semibold">{t('notFound.title')}</h1>
      <p className="text-sm text-zinc-400">
        {rich('notFound.text', {
          link: (text) => (
            <Link href="/" className="text-accent-400 hover:underline">
              {text}
            </Link>
          ),
        })}
      </p>
    </div>
  );
}
