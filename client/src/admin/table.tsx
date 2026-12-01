import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { admin } from './api';

/**
 * G12: search, filters and sorting for the admin tables. State lives in the address (?q=…&sort=…), so a filtered
 * view survives a reload and can be shared as a link. Each table names its own keys with a prefix.
 */
export interface Sorts<R> { [key: string]: (r: R) => string | number }
export function useTable<R>(rows: R[], o: { prefix: string; text: (r: R) => string; sorts: Sorts<R>; defaultSort: string; filters?: Record<string, (r: R, value: string) => boolean> }) {
  const [params, setParams] = useSearchParams();
  const p = (k: string) => `${o.prefix}${k}`;
  // Kept here first (so a checkbox or select changes at once), and copied into the address for reloads and links.
  const [state, setState] = useState<Record<string, string>>(() => Object.fromEntries([...params].filter(([k]) => k.startsWith(o.prefix))));
  useEffect(() => { setState(Object.fromEntries([...params].filter(([k]) => k.startsWith(o.prefix)))); }, [params.toString()]);
  const get = (k: string) => state[p(k)] ?? '';
  const write = (next: Record<string, string>) => {
    setState(next);
    setParams((cur) => { const n = new URLSearchParams(cur); for (const k of [...n.keys()]) if (k.startsWith(o.prefix)) n.delete(k); for (const [k, v] of Object.entries(next)) if (v) n.set(k, v); return n; }, { replace: true });
  };
  const set = (k: string, v: string) => { const next = { ...state }; if (v) next[p(k)] = v; else delete next[p(k)]; write(next); };
  const q = get('q'); const sortRaw = get('sort') || o.defaultSort;
  const desc = sortRaw.startsWith('-'); const sortKey = sortRaw.replace(/^-/, '');
  const filterValues = Object.fromEntries(Object.keys(o.filters ?? {}).map((k) => [k, get(k)]));
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    let out = rows.filter((r) => { const t = o.text(r).toLowerCase(); return words.every((w) => t.includes(w)); });
    for (const [k, fn] of Object.entries(o.filters ?? {})) if (filterValues[k]) out = out.filter((r) => fn(r, filterValues[k]));
    const key = o.sorts[sortKey] ?? o.sorts[o.defaultSort.replace(/^-/, '')];
    return [...out].sort((a, b) => { const x = key(a), y = key(b); const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' }); return desc ? -c : c; });
  }, [rows, q, sortRaw, JSON.stringify(filterValues)]);
  return {
    shown, total: rows.length, q, setQ: (v: string) => set('q', v), sortKey, desc,
    sortBy: (k: string) => set('sort', sortKey === k && !desc ? `-${k}` : k),
    filter: (k: string) => filterValues[k] ?? '', setFilter: (k: string, v: string) => set(k, v),
    active: !!q || Object.values(filterValues).some(Boolean),
    clear: () => write(state[p('sort')] ? { [p('sort')]: state[p('sort')] } : {}),
  };
}
export type Table = ReturnType<typeof useTable<any>>;

/** A column heading that sorts the table; a second click reverses. */
export function SortTh({ t, k, children, className }: { t: Table; k: string; children: ReactNode; className?: string }) {
  const on = t.sortKey === k;
  return (
    <th className={className} aria-sort={on ? (t.desc ? 'descending' : 'ascending') : 'none'}>
      <button className="sort" onClick={() => t.sortBy(k)}>{children}<span aria-hidden="true">{on ? (t.desc ? ' ▼' : ' ▲') : ' ↕'}</span></button>
    </th>
  );
}

/** Search box, the table's filters, how many rows show, and a way to clear it all. */
export function Toolbar({ t, label, children }: { t: Table; label: string; children?: ReactNode }) {
  const [q, setQ] = useState(t.q);
  useEffect(() => setQ(t.q), [t.q]);
  useEffect(() => { const id = setTimeout(() => { if (q !== t.q) t.setQ(q); }, 200); return () => clearTimeout(id); }, [q]);
  return (
    <div className="table-tools" role="search">
      <label className="field">{label}<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type to search" /></label>
      {children}
      <span className="small muted" role="status">Showing {t.shown.length} of {t.total}{t.active && <> · <button className="link" onClick={() => { setQ(''); t.clear(); }}>Clear filters</button></>}</span>
    </div>
  );
}

export function FilterSelect({ t, k, label, options }: { t: Table; k: string; label: string; options: [string, string][] }) {
  return <label className="field">{label}<select aria-label={label} value={t.filter(k)} onChange={(e) => t.setFilter(k, e.target.value)}><option value="">All</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
}
export function FilterCheck({ t, k, label }: { t: Table; k: string; label: string }) {
  return <label className="check inline"><input type="checkbox" checked={t.filter(k) === '1'} onChange={(e) => t.setFilter(k, e.target.checked ? '1' : '')} /><span>{label}</span></label>;
}

/** Every tag in use, for filters and for suggestions while typing. */
export interface TagCount { tag: string; topics: number; notes: number }
export function useAllTags() {
  const [tags, setTags] = useState<TagCount[]>([]);
  const reload = () => admin<{ tags: TagCount[] }>('GET', '/tags').then((r) => setTags(r.tags)).catch(() => undefined);
  useEffect(() => { void reload(); }, []);
  return { tags, reload };
}

export const TagChips = ({ tags, onPick }: { tags: string[]; onPick?: (t: string) => void }) =>
  tags.length ? <span className="tags">{tags.map((t) => onPick ? <button key={t} className="tag" title={`Show only “${t}”`} onClick={() => onPick(t)}>{t}</button> : <span key={t} className="tag">{t}</span>)}</span> : null;

/** Edit a list of tags: chips with ×, and an input that suggests tags already in use. Enter or comma adds. */
export function TagInput({ value, onChange, suggestions, label }: { value: string[]; onChange: (tags: string[]) => void; suggestions: string[]; label: string }) {
  const [text, setText] = useState('');
  const list = useId();
  const add = (raw: string) => {
    const tags = raw.split(',').map((x) => x.toLowerCase().replace(/[^\p{L}\p{N} -]/gu, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (tags.length) onChange([...new Set([...value, ...tags])].sort());
    setText('');
  };
  return (
    <span className="tag-input">
      {value.map((t) => <span key={t} className="tag">{t}<button className="link" aria-label={`Remove tag ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}>×</button></span>)}
      <input aria-label={label} list={list} value={text} maxLength={30} placeholder="add tag"
        onChange={(e) => { if (e.target.value.endsWith(',')) add(e.target.value); else setText(e.target.value); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(text); } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1)); }}
        onBlur={() => text && add(text)} />
      <datalist id={list}>{suggestions.filter((s) => !value.includes(s)).map((s) => <option key={s} value={s} />)}</datalist>
    </span>
  );
}
