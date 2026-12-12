// Viewer preferences: never broadcast these defaults into the shared document.
const prefix = 'study-board:tools:v1:';
export function readToolSettings<T extends object>(panel: string, defaults: T): T {
  const result = { ...defaults };
  try {
    const stored = JSON.parse(localStorage.getItem(prefix + panel) || 'null');
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return result;
    for (const key of Object.keys(defaults) as (keyof T)[]) {
      const value = stored[key];
      if (typeof value === typeof defaults[key] && (typeof value !== 'number' || Number.isFinite(value))) result[key] = value;
    }
  } catch { /* Storage may be unavailable. */ }
  return result;
}
export function saveToolSettings(panel: string, patch: object): void {
  try {
    const previous = JSON.parse(localStorage.getItem(prefix + panel) || '{}');
    localStorage.setItem(prefix + panel, JSON.stringify({ ...(previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {}), ...patch }));
  } catch { /* Keep the controls usable without persistent storage. */ }
}
