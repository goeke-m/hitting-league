import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

/** Loads apps-script/Code.js in an isolated context, the way Apps Script runs it (no Node globals). */
export function loadBackend(globals: Record<string, unknown> = {}): any {
  const path = fileURLToPath(new URL('../apps-script/Code.js', import.meta.url));
  const module = { exports: {} as any };
  runInNewContext(readFileSync(path, 'utf8'), { module, Date, JSON, Math, console, ...globals });
  return module.exports;
}
