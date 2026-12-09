export function Placeholder({ description }: { description: string }) {
  return (
    <div className="max-w-xl rounded-lg border border-dashed border-zinc-700 px-5 py-6">
      <p className="text-sm font-medium text-zinc-200">Цей розділ ще не реалізовано</p>
      <p className="mt-1 text-sm text-zinc-400">Тут буде: {description}</p>
    </div>
  );
}
