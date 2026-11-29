type Cleanup = void | (() => void);
type Render = (el: HTMLElement, params: Record<string, string>) => Cleanup;

const routes: { parts: string[]; render: Render }[] = [];
let cleanup: Cleanup;

export function route(pattern: string, render: Render): void {
  routes.push({ parts: pattern.split('/').filter(Boolean), render });
}

function match(path: string): { render: Render; params: Record<string, string> } | null {
  const segs = path.split('/').filter(Boolean).map(decodeURIComponent);
  for (const r of routes) {
    if (r.parts.length !== segs.length) continue;
    const params: Record<string, string> = {};
    const ok = r.parts.every((p, i) => {
      if (p.startsWith(':')) { params[p.slice(1)] = segs[i]; return true; }
      return p === segs[i];
    });
    if (ok) return { render: r.render, params };
  }
  return null;
}

export function navigate(path: string): void {
  location.hash = '#' + path;
}

export function start(root: HTMLElement): void {
  const run = () => {
    const path = location.hash.replace(/^#/, '') || '/scores';
    const m = match(path);
    if (!m) { navigate('/scores'); return; }
    if (typeof cleanup === 'function') cleanup();
    root.replaceChildren();
    document.querySelectorAll('nav a').forEach((a) => {
      const href = (a as HTMLAnchorElement).getAttribute('href') || '';
      a.classList.toggle('active', path.startsWith(href.replace(/^#/, '')));
    });
    cleanup = m.render(root, m.params);
  };
  window.addEventListener('hashchange', run);
  run();
}
