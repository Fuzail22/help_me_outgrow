/**
 * G13: finding a topic. Every word typed must match somewhere (title, description, short name, a topic tag or a tag
 * on its notes); matches in the title and tags count most. "My recent" is what this person followed (from the
 * server) and what they opened or searched on this device (kept in this browser only).
 */
export interface FinderTopic { id: string; slug: string; title: string; description: string; sensitive: boolean; itemCount: number; tags?: string[]; noteTags?: string[] }
export interface Recent { at: number; why: 'followed' | 'picked' | 'viewed' }

export const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();

export interface Hit<T> { topic: T; score: number; why: string | null }
export function searchTopics<T extends FinderTopic>(topics: T[], query: string, tags: string[] = []): Hit<T>[] {
  const words = norm(query).split(' ').filter(Boolean);
  const out: Hit<T>[] = [];
  for (const t of topics) {
    const own = t.tags ?? []; const notes = t.noteTags ?? [];
    if (tags.some((g) => !own.includes(g) && !notes.includes(g))) continue;
    const title = norm(t.title); const desc = norm(t.description); const slug = t.slug;
    let score = 0; let why: string | null = null;
    let all = true;
    for (const w of words) {
      const tagHit = own.find((g) => g === w) ?? own.find((g) => g.startsWith(w) || g.includes(w));
      const noteHit = notes.find((g) => g === w) ?? notes.find((g) => g.startsWith(w) || g.includes(w));
      const s = (title.split(' ').some((x) => x.startsWith(w)) ? 6 : title.includes(w) ? 4 : 0)
        + (tagHit ? (tagHit === w ? 5 : 3) : 0) + (noteHit ? (noteHit === w ? 3 : 2) : 0)
        + (desc.split(' ').some((x) => x.startsWith(w)) ? 2 : desc.includes(w) ? 1 : 0) + (slug.includes(w) ? 1 : 0);
      if (!s) { all = false; break; }
      score += s;
      if (!why && !title.includes(w)) why = tagHit ? `Tag: ${tagHit}` : noteHit ? `Notes about: ${noteHit}` : null;
    }
    if (all) out.push({ topic: t, score, why });
  }
  return out;
}

// ---- this device's history (never sent anywhere by this module)
const KEY = 'hmo_recent'; const SEARCH_KEY = 'hmo_searches';
const read = <T>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') ?? d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
export function rememberTopic(id: string, why: Recent['why']) {
  const all = read<Record<string, Recent>>(KEY, {});
  all[id] = { at: Date.now(), why };
  write(KEY, Object.fromEntries(Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 30)));
}
export const localRecent = () => read<Record<string, Recent>>(KEY, {});
export function rememberSearch(q: string) {
  const v = q.trim(); if (v.length < 2) return;
  write(SEARCH_KEY, [v, ...read<string[]>(SEARCH_KEY, []).filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 6));
}
export const recentSearches = () => read<string[]>(SEARCH_KEY, []);
export const forgetSearches = () => { try { localStorage.removeItem(SEARCH_KEY); localStorage.removeItem(KEY); } catch { /* ignore */ } };

/** Server-known follows (start dates) merged with this device's history: the latest of each wins. */
export function mergeRecent(followed: { topicId: string; startDate: string }[], local = localRecent()): Map<string, Recent> {
  const m = new Map<string, Recent>(Object.entries(local));
  for (const f of followed) { const at = Date.parse(f.startDate + 'T12:00:00Z'); const cur = m.get(f.topicId); if (!cur || cur.at < at) m.set(f.topicId, { at, why: 'followed' }); }
  return m;
}
export const recentText = (r: Recent) => `${r.why === 'followed' ? 'Followed' : r.why === 'picked' ? 'Chosen' : 'Looked at'} ${new Date(r.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
