/** True when `latest` is a higher version than `installed` ("2.2.78" > "2.2.9"; "1.0" = "1.0.0"). */
export function isNewer(latest: string, installed: string): boolean {
  const parse = (v: string) => v.split(/[.\-+]/).map((part) => Number.parseInt(part, 10) || 0);
  const a = parse(latest);
  const b = parse(installed);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}
