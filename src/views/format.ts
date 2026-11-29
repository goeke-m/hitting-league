import type { Team } from '../types';

export function formatDate(iso: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, opts);
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function teamIndex(teams: Team[]): (id: string) => Team {
  const byId = new Map(teams.map((t) => [t.id, t]));
  return (id) => byId.get(id) ?? { id, name: 'TBD', short_name: 'TBD', color: '#8a9bb5', active: false };
}

export function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

export function timeSort(a: string, b: string): number {
  const mins = (t: string) => {
    const m = /^(\d{1,2}):(\d{2})\s*([AP]M)?$/i.exec(t.trim());
    if (!m) return 9999;
    let h = Number(m[1]) % 12;
    if (m[3]?.toUpperCase() === 'PM') h += 12;
    return h * 60 + Number(m[2]);
  };
  return mins(a) - mins(b);
}
