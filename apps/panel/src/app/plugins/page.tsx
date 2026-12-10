import type { Metadata } from 'next';
import { Placeholder } from '@/components/Placeholder';

export const metadata: Metadata = { title: 'Плагіни' };

export default function PluginsPage() {
  return <Placeholder description="Пошук у каталозі uMod, встановлення й видалення в один клік." />;
}
