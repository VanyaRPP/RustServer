import type { Metadata } from 'next';
import { Plugins } from '@/components/plugins/Plugins';

export const metadata: Metadata = { title: 'Плагіни' };

export default function PluginsPage() {
  return <Plugins />;
}
