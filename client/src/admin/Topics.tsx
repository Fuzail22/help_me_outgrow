import { useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useParams } from 'react-router-dom';
import { admin } from './api';
import { ImportZip } from './ImportZip';
import { PersonPicker, type GroupRow, type Person } from './Groups';
import { FilterCheck, FilterSelect, SortTh, TagChips, TagInput, Toolbar, useAllTags, useTable } from './table';

interface Warning { id: string; why: string; match: string }
export interface Audience { mode: 'public' | 'restricted'; groups: { id: string; name: string }[]; users: Person[] }
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** "Everyone", or "2 groups, 3 people" ("Nobody yet" when restricted to no one). */
export const audienceText = (a: Audience) => a.mode === 'public' ? 'Everyone' : [a.groups.length && plural(a.groups.length, 'group'), a.users.length && (a.users.length === 1 ? '1 person' : `${a.users.length} people`)].filter(Boolean).join(', ') || 'Nobody yet';
interface T { audience: Audience; tags: string[]; noteTags: string[]; _id: string; slug: string; title: string; description: string; visibility: 'public' | 'private'; repeat: boolean; sensitive: boolean; itemCount: number; retiredAt?: string | null; own: { userId: string; status: string; visibility: string } | null; system: boolean }
interface L { id: string; number: number; body: string; attribution: string | null; status?: 'active' | 'retired'; tags: string[]; warnings: Warning[] }
/** Same words once case, accents and punctuation are ignored. */
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const words = (s: string) => new Set(norm(s).split(' ').filter(Boolean));
const overlap = (a: Set<string>, b: Set<string>) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n / Math.max(1, a.size + b.size - n); };
/**
 * Notes still sending that repeat, or nearly repeat, another note: for each, the numbers of the notes it matches.
 * Both sides of a pair are listed, so the editor chooses which copy to remove.
 */
export function likelyDuplicates(lines: Pick<L, 'id' | 'number' | 'body' | 'status'>[], near = 0.8): Map<string, number[]> {
  const live = lines.filter((l) => l.status !== 'retired').map((l) => ({ l, key: norm(l.body), w: words(l.body) }));
  const out = new Map<string, number[]>();
  const add = (id: string, n: number) => out.set(id, [...(out.get(id) ?? []), n]);
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j];
    if (a.key === b.key || overlap(a.w, b.w) >= near) { add(a.l.id, b.l.number); add(b.l.id, a.l.number); }
  }
  return out;
}

export function Topics() {
  return <Routes><Route path="/" element={<List />} /><Route path=":id" element={<Detail />} /></Routes>;
}

const Flags = ({ w }: { w: Warning[] }) => (w.length ? <span className="draft-flag" title={w.map((x) => x.why).join(' ')}>May look like spam: {w.map((x) => x.match).join(', ')}</span> : null);

const status = (t: T) => (t.retiredAt ? 'retired' : t.visibility === 'public' ? 'public' : 'private');
const STATUS_TEXT: Record<string, string> = { public: 'yes', private: 'not yet', retired: 'retired' };

function List() {
  const [topics, setTopics] = useState<T[]>([]);
  const [review, setReview] = useState<{ _id: string; title: string; email: string; platformTopicId: string }[]>([]);
  const [form, setForm] = useState({ slug: '', title: '', description: '', sensitive: false });
  const [error, setError] = useState<string | null>(null);
  const all = useAllTags();
  const load = async () => { setTopics((await admin<{ topics: T[] }>('GET', '/topics')).topics); setReview((await admin<{ topics: any[] }>('GET', '/own-topics?status=review')).topics); void all.reload(); };
  useEffect(() => { void load(); }, []);
  const act = async (fn: () => Promise<unknown>) => { setError(null); try { await fn(); await load(); } catch (e: any) { setError(e.message); } };
  const curated = useMemo(() => topics.filter((t) => !t.own && !t.system), [topics]);
  const t = useTable(curated, {
    prefix: 't.', defaultSort: 'title',
    text: (x) => [x.title, x.slug, x.description, ...x.tags, ...x.noteTags].join(' '),
    sorts: { title: (x) => x.title, notes: (x) => x.itemCount, status: (x) => status(x), who: (x) => audienceText(x.audience), tags: (x) => x.tags.length },
    filters: {
      status: (x, v) => status(x) === v,
      who: (x, v) => x.audience.mode === v,
      tag: (x, v) => x.tags.includes(v) || x.noteTags.includes(v),
      sensitive: (x) => x.sensitive,
    },
  });
  return (
    <>
      <h1>Topics</h1>
      <p className="muted">Topics and their notes live on the notification platform; this page manages them through its content API. Notes are only added at the end or edited, never deleted or reordered, so every person’s place in a course stays right. A new topic starts private; make it public when its notes are ready. “Who sees it” narrows a public topic to chosen groups and people (open the topic to change it); set it before making a new topic public if it is not for everyone. Tags help people find topics; click a tag to filter by it.</p>
      <Toolbar t={t} label="Search topics (title, short name, description, tags)">
        <FilterSelect t={t} k="status" label="Shown to people" options={[['public', 'Yes'], ['private', 'Not yet'], ['retired', 'Retired']]} />
        <FilterSelect t={t} k="who" label="Who sees it" options={[['public', 'Everyone'], ['restricted', 'Chosen groups and people']]} />
        <FilterSelect t={t} k="tag" label="Tag (topic or its notes)" options={all.tags.map((x) => [x.tag, `${x.tag} (${x.topics + x.notes})`])} />
        <FilterCheck t={t} k="sensitive" label="Sensitive only" />
      </Toolbar>
      <table className="table"><thead><tr><SortTh t={t} k="title">Topic</SortTh><SortTh t={t} k="tags">Tags</SortTh><SortTh t={t} k="notes">Notes</SortTh><SortTh t={t} k="status">Shown to people</SortTh><SortTh t={t} k="who">Who sees it</SortTh><th /></tr></thead><tbody>
        {t.shown.map((x) => (
          <tr key={x._id}><td><Link to={x._id}>{x.title}</Link> <span className="small muted">{x.slug}{x.sensitive ? ' · sensitive' : ''}</span></td>
            <td><TagChips tags={x.tags} onPick={(v) => t.setFilter('tag', v)} /></td>
            <td>{x.itemCount}</td>
            <td>{STATUS_TEXT[status(x)]}</td>
            <td className="small"><Link to={x._id}>{audienceText(x.audience)}</Link></td>
            <td>{x.visibility === 'private' ? <button className="link" onClick={() => act(() => admin('PATCH', `/topics/${x._id}`, { visibility: 'public' }))}>Make public</button>
              : <button className="link" onClick={() => act(() => admin('PATCH', `/topics/${x._id}`, { retired: !x.retiredAt }))}>{x.retiredAt ? 'Un-retire' : 'Retire'}</button>}</td></tr>
        ))}
      </tbody></table>
      {!t.shown.length && <p className="muted">{curated.length ? 'No topic matches.' : 'No topics yet.'}</p>}
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void act(async () => { await admin('POST', '/topics', { ...form, visibility: 'private' }); setForm({ slug: '', title: '', description: '', sensitive: false }); }); }}>
        <strong>New topic</strong>
        <label className="field">Title<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value, slug: form.slug || '' })} /></label>
        <label className="field">Short name (a-z, 0-9, -)<input required pattern="[a-z0-9-]{2,40}" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} /></label>
        <label className="field">Description<input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={form.sensitive} onChange={(e) => setForm({ ...form, sensitive: e.target.checked })} /><span>Sensitive (shows care text when people choose it)</span></label>
        <button className="btn primary">Create</button>
      </form>
      <ImportZip onDone={load} />
      <h2>People’s own topics waiting for review (VAVP3, public)</h2>
      {review.length ? <ul>{review.map((r) => <li key={r._id}><Link to={r.platformTopicId}>{r.title}</Link> by {r.email} — <button className="link" onClick={() => act(() => admin('POST', `/own-topics/${r._id}/approve`))}>Approve and publish</button> · <button className="link danger" onClick={() => act(() => admin('POST', `/own-topics/${r._id}/reject`))}>Reject</button></li>)}</ul> : <p className="muted">None.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

function Detail() {
  const { id } = useParams();
  const [topic, setTopic] = useState<T | null>(null);
  const [lines, setLines] = useState<L[]>([]);
  const [text, setText] = useState('');
  const [check, setCheck] = useState<Warning[] | null>(null);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkTag, setBulkTag] = useState('');
  const all = useAllTags();
  const suggestions = all.tags.map((x) => x.tag);
  const load = async () => {
    const [l, ts] = await Promise.all([admin<{ lines: L[] }>('GET', `/topics/${id}/lines`), admin<{ topics: T[] }>('GET', '/topics')]);
    setLines(l.lines); setTopic(ts.topics.find((x) => x._id === id) ?? null); void all.reload();
  };
  useEffect(() => { void load(); setPicked(new Set()); }, [id]);
  const act = async (fn: () => Promise<unknown>) => { setError(null); try { await fn(); await load(); } catch (e: any) { setError(e.message); } };
  const flagged = lines.filter((l) => l.warnings.length).length;
  const dupes = useMemo(() => likelyDuplicates(lines), [lines]);
  const removed = lines.filter((l) => l.status === 'retired').length;
  const remove = (l: L) => { if (window.confirm(`Remove note ${l.number}? It stops being sent. Nobody's place in the course moves, and you can restore it later.`)) void act(() => admin('POST', `/topics/${id}/lines/${l.id}/remove`)); };
  const t = useTable(lines, {
    prefix: 'n.', defaultSort: 'number',
    text: (l) => [l.body, l.attribution ?? '', ...l.tags, `#${l.number}`].join(' '),
    sorts: { number: (l) => l.number, body: (l) => l.body, length: (l) => l.body.length, tags: (l) => l.tags.join(' ') || '￿', status: (l) => l.status ?? 'active' },
    filters: {
      status: (l, v) => (l.status ?? 'active') === v,
      tag: (l, v) => (v === '(none)' ? !l.tags.length : l.tags.includes(v)),
      spam: (l) => l.warnings.length > 0,
      dupes: (l) => dupes.has(l.id),
    },
  });
  const visible = t.shown.map((l) => l.id);
  const allPicked = visible.length > 0 && visible.every((x) => picked.has(x));
  const toggle = (lid: string) => setPicked((cur) => { const n = new Set(cur); if (n.has(lid)) n.delete(lid); else n.add(lid); return n; });
  const bulk = (op: 'add' | 'remove') => { const tag = bulkTag.trim(); if (!tag) return; void act(async () => { await admin('POST', `/topics/${id}/lines/tags`, { lineIds: [...picked], [op]: [tag] }); setBulkTag(''); }); };
  const lineTags = (l: L, tags: string[]) => void act(() => admin('PUT', `/topics/${id}/lines/${l.id}/tags`, { tags }));
  return (
    <>
      <p className="small"><Link to="/admin/topics">← Topics</Link></p>
      {topic && (
        <>
          <h1>{topic.title}</h1>
          <div className="field">Topic tags <TagInput label="Topic tags" value={topic.tags} suggestions={suggestions} onChange={(tags) => void act(() => admin('PUT', `/topics/${id}/tags`, { tags }))} /></div>
        </>
      )}
      <AudienceEditor id={id!} />
      <h2>Notes</h2>
      <p className="muted">{lines.length - removed} notes{removed ? ` (${removed} removed)` : ''}{flagged ? ` · ${flagged} may look like spam to Chrome (hover the flag for why)` : ''} · {dupes.size} likely duplicates.</p>
      <Toolbar t={t} label="Search notes (text, attribution, tags, #number)">
        <FilterSelect t={t} k="status" label="Status" options={[['active', 'Sending'], ['retired', 'Removed']]} />
        <FilterSelect t={t} k="tag" label="Tag" options={[['(none)', 'No tags'], ...[...new Set(lines.flatMap((l) => l.tags))].sort().map((x): [string, string] => [x, x])]} />
        <FilterCheck t={t} k="spam" label={`May look like spam (${flagged})`} />
        <FilterCheck t={t} k="dupes" label={`Likely duplicates (${dupes.size})`} />
      </Toolbar>
      {picked.size > 0 && (
        <div className="bulk-bar" role="region" aria-label="Selected notes">
          <strong>{picked.size} selected</strong>
          <input aria-label="Tag for selected notes" list="bulk-tags" value={bulkTag} maxLength={30} placeholder="tag" onChange={(e) => setBulkTag(e.target.value)} />
          <datalist id="bulk-tags">{suggestions.map((x) => <option key={x} value={x} />)}</datalist>
          <button className="btn secondary" disabled={!bulkTag.trim()} onClick={() => bulk('add')}>Add tag</button>
          <button className="btn secondary" disabled={!bulkTag.trim()} onClick={() => bulk('remove')}>Remove tag</button>
          <button className="link" onClick={() => setPicked(new Set())}>Clear selection</button>
        </div>
      )}
      <table className="table notes-table"><thead><tr>
        <th><input type="checkbox" aria-label="Select all shown notes" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(visible))} /></th>
        <SortTh t={t} k="number">#</SortTh><SortTh t={t} k="body">Note</SortTh><SortTh t={t} k="tags">Tags</SortTh><SortTh t={t} k="status">Status</SortTh><th /></tr></thead><tbody>
        {t.shown.map((l) => (
          <tr key={l.id} className={l.status === 'retired' ? 'muted' : undefined}>
            <td><input type="checkbox" aria-label={`Select note ${l.number}`} checked={picked.has(l.id)} onChange={() => toggle(l.id)} /></td>
            <td>{l.number}</td>
            <td>{editing?.id === l.id
              ? <span className="inline-form"><input aria-label={`Note ${l.number}`} value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} /><button className="btn primary" onClick={() => act(async () => { await admin('PATCH', `/topics/${id}/lines/${l.id}`, { body: editing.body }); setEditing(null); })}>Save</button><button className="link" onClick={() => setEditing(null)}>Cancel</button></span>
              : <>{l.status === 'retired' ? <s>{l.body}</s> : l.body} <Flags w={l.warnings} />{dupes.has(l.id) && <span className="draft-flag">like note {dupes.get(l.id)!.join(', ')}</span>}</>}</td>
            <td><TagInput label={`Tags of note ${l.number}`} value={l.tags} suggestions={suggestions} onChange={(tags) => lineTags(l, tags)} /></td>
            <td>{l.status === 'retired' ? 'removed' : 'sending'}</td>
            <td className="nowrap">{l.status === 'retired'
              ? <button className="link small" onClick={() => act(() => admin('POST', `/topics/${id}/lines/${l.id}/restore`))}>Restore</button>
              : <><button className="link small" onClick={() => setEditing({ id: l.id, body: l.body })}>Edit</button> · <button className="link small danger" onClick={() => remove(l)}>Remove</button></>}</td>
          </tr>
        ))}
      </tbody></table>
      {!t.shown.length && <p className="muted">{lines.length ? 'No note matches.' : 'No notes yet.'}</p>}
      <label className="field">Add notes at the end, one per line<textarea rows={5} value={text} onChange={(e) => { setText(e.target.value); setCheck(null); }} /></label>
      <div className="actions left">
        <button className="btn secondary" onClick={async () => setCheck((await admin<{ warnings: Warning[] }>('POST', '/content-check', { text })).warnings)}>Check wording</button>
        <button className="btn primary" disabled={!text.trim()} onClick={() => act(async () => { await admin('POST', `/topics/${id}/lines`, { lines: text.split('\n').map((b) => b.trim()).filter(Boolean).map((body) => ({ body })) }); setText(''); })}>Add</button>
      </div>
      {check && (check.length ? <div className="callout warn"><strong>This may look like spam to Chrome on Android:</strong><ul>{check.map((w) => <li key={w.id}>“{w.match}” — {w.why}</li>)}</ul></div> : <p role="status">No spam-like wording found.</p>)}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

/** G11: show the topic to everyone, or only to chosen groups and people. Saved on the server, audited. */
function AudienceEditor({ id }: { id: string }) {
  const [saved, setSaved] = useState<Audience | null>(null);
  const [draft, setDraft] = useState<Audience | null>(null);
  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [state, setState] = useState<{ error?: string; ok?: boolean; refused?: boolean }>({});
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  useEffect(() => {
    admin<Audience & { curated: boolean; visibility?: 'public' | 'private' }>('GET', `/topics/${id}/audience`).then(({ curated, visibility: v, ...a }) => { if (!curated) return setState({ refused: true }); setVisibility(v ?? 'public'); setSaved(a); setDraft(a); }).catch(() => setState({ refused: true }));
    void admin<{ groups: GroupRow[] }>('GET', '/groups').then((r) => setGroups(r.groups));
  }, [id]);
  if (state.refused || !draft || !saved) return null;
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  const toggleGroup = (g: GroupRow) => setDraft({ ...draft, groups: draft.groups.some((x) => x.id === g._id) ? draft.groups.filter((x) => x.id !== g._id) : [...draft.groups, { id: g._id, name: g.name }] });
  const save = async () => {
    setState({});
    try {
      const body = draft.mode === 'public' ? { mode: 'public' } : { mode: 'restricted', groupIds: draft.groups.map((g) => g.id), userIds: draft.users.map((u) => u.id) };
      const a = await admin<Audience>('PUT', `/topics/${id}/audience`, body); setSaved(a); setDraft(a); setState({ ok: true });
    } catch (e: any) { setState({ error: e.message }); }
  };
  return (
    <section className="audience-box" aria-labelledby="audience-h">
      <h2 id="audience-h">Who sees this topic</h2>
      {visibility === 'private' && <div className="callout warn" role="alert"><strong>This topic is private, so nobody can see it yet, whoever is chosen below.</strong> Use “Make public” on the Topics list; then it is shown to the audience you pick here.</div>}
      <label className="check"><input type="radio" name="aud" checked={draft.mode === 'public'} onChange={() => setDraft({ ...draft, mode: 'public' })} /><span>Everyone</span></label>
      <label className="check"><input type="radio" name="aud" checked={draft.mode === 'restricted'} onChange={() => setDraft({ ...draft, mode: 'restricted' })} /><span>Only chosen groups and people (hidden from everyone else)</span></label>
      {draft.mode === 'restricted' && (
        <>
          <h3>Groups</h3>
          {groups.length ? groups.map((g) => <label key={g._id} className="check"><input type="checkbox" checked={draft.groups.some((x) => x.id === g._id)} onChange={() => toggleGroup(g)} /><span>{g.name} <span className="small muted">({g.memberCount})</span></span></label>)
            : <p className="muted small">No groups yet; create them under <Link to="/admin/groups">Groups</Link>.</p>}
          <h3>People</h3>
          {draft.users.length ? <ul>{draft.users.map((u) => <li key={u.id}>{u.name} <span className="small muted">{u.email}</span> <button className="link danger" onClick={() => setDraft({ ...draft, users: draft.users.filter((x) => x.id !== u.id) })}>Remove</button></li>)}</ul> : <p className="muted small">Nobody chosen by name.</p>}
          <PersonPicker exclude={draft.users.map((u) => u.id)} onPick={(p) => setDraft({ ...draft, users: [...draft.users, p] })} />
        </>
      )}
      <p>Now: <strong>{audienceText(saved)}</strong>{saved.mode === 'restricted' && (saved.groups.length || saved.users.length) ? ` — ${[...saved.groups.map((g) => g.name), ...saved.users.map((u) => u.name)].join(', ')}` : ''}</p>
      <p className="muted small">People who lose access keep any course already running on this topic; they cannot start a new one.</p>
      <div className="actions left"><button className="btn primary" disabled={!changed} onClick={() => void save()}>Save</button>{changed && <button className="link" onClick={() => setDraft(saved)}>Undo changes</button>}</div>
      {state.ok && <p role="status">Saved.</p>}
      {state.error && <p className="error" role="alert">{state.error}</p>}
    </section>
  );
}
