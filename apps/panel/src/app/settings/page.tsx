import type { Metadata } from 'next';
import { Placeholder } from '@/components/Placeholder';

export const metadata: Metadata = { title: 'Налаштування' };

export default function SettingsPage() {
  return <Placeholder description="Назва сервера, карта, seed, кількість гравців." />;
}
