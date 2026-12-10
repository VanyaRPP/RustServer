import type { Metadata } from 'next';
import { Settings } from '@/components/settings/Settings';

export const metadata: Metadata = { title: 'Налаштування' };

export default function SettingsPage() {
  return <Settings />;
}
