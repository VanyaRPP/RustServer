import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="max-w-xl">
      <h1 className="mb-2 text-xl font-semibold">Сторінку не знайдено</h1>
      <p className="text-sm text-zinc-400">
        Такої сторінки в панелі немає.{' '}
        <Link href="/" className="text-accent-400 hover:underline">
          Повернутися на огляд
        </Link>
      </p>
    </div>
  );
}
