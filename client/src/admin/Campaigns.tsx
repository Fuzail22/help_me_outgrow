import { useEffect, useState } from 'react';
import { admin, can, dollars, rupees, when } from './api';
import type { AdminMe } from './Admin';
import { FilterCheck, FilterSelect, SortTh, Toolbar, useTable } from './table';

/** G16: one link per place a link goes, and what each brought (visits, sign-ups, first courses, purchases). */
interface Stats { visits: number; signups: number; courses: number; paid: number; revenue: Record<string, number>; lastVisit: string | null }
interface Link { _id: string; source: string; medium: string; campaign: string; channel: string; placement: string; postedAt: string | null; notes: string; createdBy: string; createdAt: string; archivedAt: string | null; url: string; stats: Stats }
interface Data { channels: Record<string, { label: string; medium: string; prefix: string }>; links: Link[]; untracked: ({ source: string } & Stats)[] }
const money = (r: Record<string, number>) => Object.entries(r).map(([c, v]) => (c === 'INR' ? rupees(v) : dollars(v))).join(' + ') || '—';
const total = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);
const KINDS: Record<string, string[]> = { instagram: ['reel', 'story', 'post', 'bio'], whatsapp: ['group', 'status', 'chat'], youtube: ['short', 'video', 'bio'], facebook: ['post', 'group', 'page'], linkedin: ['post', 'profile'], x: ['post', 'bio'], email: ['newsletter', 'signature'], custom: [''] };

export function Campaigns({ me }: { me: AdminMe }) {
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; placement: string; postedAt: string; notes: string } | null>(null);
  const empty = { channel: 'instagram', kind: 'reel', source: '', medium: 'social', campaign: '', placement: '', postedAt: '', notes: '' };
  const [form, setForm] = useState(empty);
  const editor = can(me, 'editor');
  const load = () => admin<Data>('GET', '/campaigns').then(setD).catch((e) => setError(e.message));
  useEffect(() => { void load(); }, []);
  // Suggest the next free source for the channel and kind (ig_reel1, ig_reel2 …) unless the editor typed their own.
  const [typed, setTyped] = useState(false);
  useEffect(() => {
    if (!editor || typed) return;
    let stale = false; // a suggestion that arrives after the editor typed their own (or changed channel) is dropped
    void admin<{ source: string; medium: string }>('GET', `/campaigns/suggest?channel=${form.channel}&kind=${encodeURIComponent(form.kind)}`).then((s) => { if (!stale) setForm((f) => ({ ...f, source: s.source, medium: f.channel === 'custom' ? f.medium : s.medium })); });
    return () => { stale = true; };
  }, [form.channel, form.kind, typed, d?.links.length]);
  const act = async (fn: () => Promise<unknown>) => { setError(null); try { await fn(); await load(); } catch (e: any) { setError(e.message); } };
  const copy = async (l: Link) => { try { await navigator.clipboard.writeText(l.url); setCopied(l._id); setTimeout(() => setCopied((c) => (c === l._id ? null : c)), 2000); } catch { window.prompt('Copy this link', l.url); } };

  const links = d?.links ?? [];
  const t = useTable(links, {
    prefix: 'c.', defaultSort: '-createdAt',
    text: (l) => [l.source, l.medium, l.campaign, l.channel, l.placement, l.notes].join(' '),
    sorts: { source: (l) => l.source, channel: (l) => l.channel, medium: (l) => l.medium, campaign: (l) => l.campaign, placement: (l) => l.placement, postedAt: (l) => l.postedAt ?? '', createdAt: (l) => l.createdAt,
      visits: (l) => l.stats.visits, signups: (l) => l.stats.signups, courses: (l) => l.stats.courses, paid: (l) => l.stats.paid, revenue: (l) => total(l.stats.revenue) },
    filters: { channel: (l, v) => l.channel === v, medium: (l, v) => l.medium === v, campaign: (l, v) => l.campaign === v, archived: (l) => !!l.archivedAt, live: (l) => !l.archivedAt },
  });
  if (!d) return error ? <p className="error" role="alert">{error}</p> : <p className="muted" aria-busy="true">Loading…</p>;
  const opts = (f: (l: Link) => string) => [...new Set(links.map(f))].sort().map((v): [string, string] => [v, d.channels[v]?.label ?? v]);
  const sum = links.reduce((a, l) => ({ visits: a.visits + l.stats.visits, signups: a.signups + l.stats.signups, courses: a.courses + l.stats.courses, paid: a.paid + l.stats.paid }), { visits: 0, signups: 0, courses: 0, paid: 0 });
  return (
    <>
      <h1>Campaign links</h1>
      <p className="muted">One link for each place you share help me outgrow, so you can see which ones bring people. Visits are counted without knowing who visited; sign-ups, first courses and purchases are counted for accounts first made after arriving through the link (within 30 days).</p>
      <div className="stat-row">
        <div className="stat"><strong>{links.filter((l) => !l.archivedAt).length}</strong><span>links in use</span></div>
        <div className="stat"><strong>{sum.visits}</strong><span>visits</span></div>
        <div className="stat"><strong>{sum.signups}</strong><span>sign-ups</span></div>
        <div className="stat"><strong>{sum.courses}</strong><span>started a course</span></div>
        <div className="stat"><strong>{sum.paid}</strong><span>paid</span></div>
      </div>

      {editor && (
        <form className="inline-form campaign-form" onSubmit={(e) => { e.preventDefault(); void act(async () => {
          await admin('POST', '/campaigns', { channel: form.channel, source: form.source, ...(form.medium ? { medium: form.medium } : {}), campaign: form.campaign, placement: form.placement, postedAt: form.postedAt || null, notes: form.notes });
          setForm({ ...empty, channel: form.channel, kind: form.kind, campaign: form.campaign }); setTyped(false);
        }); }}>
          <strong>New link</strong>
          <label className="field">Channel<select aria-label="Channel" value={form.channel} onChange={(e) => { const channel = e.target.value; setTyped(false); setForm({ ...form, channel, kind: KINDS[channel][0], medium: d.channels[channel].medium }); }}>
            {Object.entries(d.channels).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}</select></label>
          {form.channel !== 'custom'
            ? <label className="field">Kind<select aria-label="Kind" value={form.kind} onChange={(e) => { setTyped(false); setForm({ ...form, kind: e.target.value }); }}>{KINDS[form.channel].map((k) => <option key={k} value={k}>{k}</option>)}</select></label>
            : <label className="field">Short name<input value={form.kind} placeholder="e.g. poster" onChange={(e) => { setTyped(false); setForm({ ...form, kind: e.target.value }); }} /></label>}
          <label className="field">Medium<input required value={form.medium} placeholder="e.g. poster, podcast" onChange={(e) => setForm({ ...form, medium: e.target.value })} disabled={form.channel !== 'custom'} /></label>
          <label className="field">Source (in the link)<input required pattern="[a-zA-Z0-9_.\-]{1,40}" value={form.source} onChange={(e) => { setTyped(true); setForm({ ...form, source: e.target.value }); }} /></label>
          <label className="field">Campaign<input required pattern="[a-zA-Z0-9_.\-]{1,40}" value={form.campaign} placeholder="e.g. launch_jan27" onChange={(e) => setForm({ ...form, campaign: e.target.value })} /></label>
          <label className="field">Where it went<input required maxLength={200} value={form.placement} placeholder="e.g. Reel: three ways to rest" onChange={(e) => setForm({ ...form, placement: e.target.value })} /></label>
          <label className="field">Posted on<input type="date" value={form.postedAt} onChange={(e) => setForm({ ...form, postedAt: e.target.value })} /></label>
          <label className="field">Notes<input maxLength={500} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          <button className="btn primary">Make link</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      <Toolbar t={t} label="Search links (source, campaign, where it went, notes)">
        <FilterSelect t={t} k="channel" label="Channel" options={opts((l) => l.channel)} />
        <FilterSelect t={t} k="medium" label="Medium" options={opts((l) => l.medium)} />
        <FilterSelect t={t} k="campaign" label="Campaign" options={opts((l) => l.campaign)} />
        <FilterCheck t={t} k="live" label="In use only" />
        <FilterCheck t={t} k="archived" label="Archived only" />
      </Toolbar>
      <table className="table campaigns-table"><thead><tr>
        <SortTh t={t} k="source">Link</SortTh><SortTh t={t} k="channel">Channel</SortTh><SortTh t={t} k="medium">Medium</SortTh><SortTh t={t} k="campaign">Campaign</SortTh>
        <SortTh t={t} k="placement">Where it went</SortTh><SortTh t={t} k="postedAt">Posted</SortTh>
        <SortTh t={t} k="visits">Visits</SortTh><SortTh t={t} k="signups">Sign-ups</SortTh><SortTh t={t} k="courses">Courses</SortTh><SortTh t={t} k="paid">Paid</SortTh><SortTh t={t} k="revenue">Revenue</SortTh><th />
      </tr></thead><tbody>
        {t.shown.map((l) => (
          <tr key={l._id} className={l.archivedAt ? 'muted' : undefined}>
            <td><code>{l.source}</code> <button className="link small" aria-label={`Copy link ${l.source}`} onClick={() => void copy(l)}>{copied === l._id ? 'Copied' : 'Copy link'}</button>{l.archivedAt && <span className="badge">archived</span>}</td>
            <td>{d.channels[l.channel]?.label ?? l.channel}</td><td>{l.medium}</td><td>{l.campaign}</td>
            <td>{editing?.id === l._id
              ? <span className="inline-form">
                  <input aria-label={`Where ${l.source} went`} value={editing.placement} onChange={(e) => setEditing({ ...editing, placement: e.target.value })} />
                  <input aria-label={`Posted on (${l.source})`} type="date" value={editing.postedAt} onChange={(e) => setEditing({ ...editing, postedAt: e.target.value })} />
                  <input aria-label={`Notes for ${l.source}`} value={editing.notes} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
                  <button className="btn primary" onClick={() => void act(async () => { await admin('PATCH', `/campaigns/${l._id}`, { placement: editing.placement, postedAt: editing.postedAt || null, notes: editing.notes }); setEditing(null); })}>Save</button>
                  <button className="link" onClick={() => setEditing(null)}>Cancel</button>
                </span>
              : <>{l.placement}{l.notes && <span className="small muted"> · {l.notes}</span>}</>}</td>
            <td className="small">{l.postedAt ?? '—'}</td>
            <td>{l.stats.visits}</td><td>{l.stats.signups}</td><td>{l.stats.courses}</td><td>{l.stats.paid}</td><td className="small">{money(l.stats.revenue)}</td>
            <td className="nowrap">{editor && editing?.id !== l._id && <>
              <button className="link small" onClick={() => setEditing({ id: l._id, placement: l.placement, postedAt: l.postedAt ?? '', notes: l.notes })}>Edit</button> · <button className="link small" onClick={() => void act(() => admin('PATCH', `/campaigns/${l._id}`, { archived: !l.archivedAt }))}>{l.archivedAt ? 'Bring back' : 'Archive'}</button>
            </>}</td>
          </tr>
        ))}
      </tbody></table>
      {!t.shown.length && <p className="muted">{links.length ? 'No link matches.' : 'No links yet. Make one above for each place you share the app.'}</p>}

      <h2>Arrivals from unknown links</h2>
      <p className="muted small">Sources seen in visits or sign-ups that have no link here: typed by hand, or from an old link. Register one to keep its numbers with a name and a place.</p>
      {d.untracked.length ? (
        <table className="table"><thead><tr><th>Source</th><th>Visits</th><th>Sign-ups</th><th>Last visit</th><th /></tr></thead><tbody>
          {d.untracked.map((u) => <tr key={u.source}><td><code>{u.source}</code></td><td>{u.visits}</td><td>{u.signups}</td><td className="small">{u.lastVisit ? when(u.lastVisit) : '—'}</td>
            <td>{editor && <button className="link small" onClick={() => { setTyped(true); setForm({ ...empty, channel: 'custom', kind: '', medium: '', source: u.source }); window.scrollTo({ top: 0 }); }}>Register</button>}</td></tr>)}
        </tbody></table>
      ) : <p className="muted">None.</p>}
    </>
  );
}
