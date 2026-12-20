import { useMemo, useState } from 'react';
import { forgetSearches, norm, recentSearches, recentText, rememberSearch, searchTopics, type FinderTopic, type Recent } from '../lib/search';

type Sort = 'best' | 'recent' | 'az' | 'notes';
const SORTS: [Sort, string][] = [['best', 'Best match'], ['recent', 'My recent'], ['az', 'A to Z'], ['notes', 'Most notes']];

/**
 * G13: search topics by name, description, tags (on the topic and on its notes), and by what this person did lately.
 * Picking a card is the same as before; everything else only narrows or orders the list.
 */
export function TopicFinder<T extends FinderTopic>({ topics, recent, selectedId, onPick, onSearch, onTag, compact = false }: {
  topics: T[]; recent: Map<string, Recent>; selectedId?: string | null; onPick: (t: T) => void; onSearch?: (q: string, tags: string[], results: number) => void; onTag?: (tag: string) => void; compact?: boolean;
}) {
  const [q, setQ] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort | null>(null);
  const [past, setPast] = useState(recentSearches);
  const effective: Sort = sort ?? (q.trim() || tags.length ? 'best' : recent.size ? 'recent' : 'best');
  // The tags people can tap: the most used across the topics they may see.
  const topTags = useMemo(() => {
    const c = new Map<string, number>();
    for (const t of topics) for (const g of new Set([...(t.tags ?? []), ...(t.noteTags ?? [])])) c.set(g, (c.get(g) ?? 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 14).map(([g]) => g);
  }, [topics]);
  const hits = useMemo(() => {
    const h = searchTopics(topics, q, tags);
    const at = (t: T) => recent.get(t.id)?.at ?? 0;
    const order: Record<Sort, (a: typeof h[number], b: typeof h[number]) => number> = {
      best: (a, b) => b.score - a.score || at(b.topic) - at(a.topic) || a.topic.title.localeCompare(b.topic.title),
      recent: (a, b) => at(b.topic) - at(a.topic) || b.score - a.score || a.topic.title.localeCompare(b.topic.title),
      az: (a, b) => a.topic.title.localeCompare(b.topic.title),
      notes: (a, b) => b.topic.itemCount - a.topic.itemCount || a.topic.title.localeCompare(b.topic.title),
    };
    return h.sort(order[effective]);
  }, [topics, q, tags, effective, recent]);
  const done = () => { if (q.trim()) { rememberSearch(q); setPast(recentSearches()); } onSearch?.(q.trim(), tags, hits.length); };
  const toggle = (g: string) => { if (!tags.includes(g)) onTag?.(g); setTags((cur) => (cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g])); };
  const filtering = !!q.trim() || tags.length > 0;
  const queryWords = norm(q).split(' ').filter(Boolean);
  return (
    <div className={'finder' + (compact ? ' compact' : '')}>
      <div className="finder-bar" role="search">
        <label className="field grow">Search topics
          <input type="search" value={q} placeholder="A feeling, a word, a tag…" enterKeyHint="search" autoComplete="off"
            onChange={(e) => setQ(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } }} />
        </label>
        <label className="field">Order<select aria-label="Order" value={effective} onChange={(e) => setSort(e.target.value as Sort)}>{SORTS.filter(([v]) => v !== 'recent' || recent.size).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      </div>
      {!q && past.length > 0 && (
        <p className="finder-past small"><span className="muted">Recent searches:</span> {past.map((x) => <button key={x} className="chip small" onClick={() => setQ(x)}>{x}</button>)} <button className="link small" onClick={() => { forgetSearches(); setPast([]); }}>Forget</button></p>
      )}
      {topTags.length > 0 && (
        <div className="chips finder-tags" role="group" aria-label="Tags">
          {topTags.map((g) => <button key={g} className={'chip small' + (tags.includes(g) ? ' on' : '')} aria-pressed={tags.includes(g)} onClick={() => toggle(g)}>{g}</button>)}
        </div>
      )}
      <p className="small muted" role="status" aria-live="polite">{filtering ? `${hits.length} of ${topics.length} ${topics.length === 1 ? 'topic' : 'topics'}` : `${topics.length} ${topics.length === 1 ? 'topic' : 'topics'}`}{filtering && <> · <button className="link" onClick={() => { setQ(''); setTags([]); }}>Clear</button></>}</p>
      <div className="cards">
        {hits.map(({ topic: t, why }) => {
          const r = recent.get(t.id);
          const shownTags = [...new Set([...(t.tags ?? []), ...tags.filter((g) => t.noteTags?.includes(g))])];
          return (
            <button key={t.id} className={'card' + (selectedId === t.id ? ' on' : '')} aria-pressed={selectedId === t.id} onClick={() => { if (q.trim()) rememberSearch(q); onPick(t); }}>
              <strong>{t.title}</strong><span>{t.description}</span>
              {shownTags.length > 0 && <span className="tags">{shownTags.map((g) => <span key={g} className={'tag' + (tags.includes(g) || queryWords.some((w) => g.includes(w)) ? ' hit' : '')}>{g}</span>)}</span>}
              {(why || r) && <em className="small">{[why, r && recentText(r)].filter(Boolean).join(' · ')}</em>}
            </button>
          );
        })}
      </div>
      {!hits.length && <p>No topic matches{q ? ` “${q}”` : ''}{tags.length ? ` with ${tags.join(', ')}` : ''}. Try a shorter word, or <button className="link" onClick={() => { setQ(''); setTags([]); }}>show all topics</button>.</p>}
    </div>
  );
}
