import type { Metadata } from 'next';
import { Placeholder } from '@/components/Placeholder';

export const metadata: Metadata = { title: 'Гравці' };

export default function PlayersPage() {
  return <Placeholder description="Хто онлайн, кік, бан, права адміністратора." />;
}
