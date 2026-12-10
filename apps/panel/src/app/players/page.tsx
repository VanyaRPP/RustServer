import type { Metadata } from 'next';
import { Players } from '@/components/players/Players';

export const metadata: Metadata = { title: 'Гравці' };

export default function PlayersPage() {
  return <Players />;
}
