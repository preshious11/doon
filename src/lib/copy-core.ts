// How a piece of wording is found. The newest copy from the backend wins, then the copy cached on this phone, then the text bundled
// with the app, so the app always has something sensible to say, even offline on a first launch.
export function resolveCopy(
  key: string,
  sources: { remote?: Record<string, string>; cached?: Record<string, string>; defaults: Record<string, string> },
  vars?: Record<string, string | number>,
): string {
  const found = sources.remote?.[key] ?? sources.cached?.[key] ?? sources.defaults[key] ?? key;
  if (!vars) return found;
  return found.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}
