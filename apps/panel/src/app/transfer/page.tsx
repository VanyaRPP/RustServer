import type { Metadata } from 'next';
import { Transfer } from '@/components/transfer/Transfer';

export const metadata: Metadata = { title: 'Експорт / Імпорт' };

export default function TransferPage() {
  return <Transfer />;
}
