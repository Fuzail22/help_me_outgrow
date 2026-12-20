import { useState } from 'react';
import { Link } from 'react-router-dom';
import { admin } from './api';
import { SortTh, Toolbar, useAllTags, useTable, FilterSelect } from './table';

/** G12: every tag in use, how often, and renaming (or merging, by renaming onto another) and deleting everywhere. */
export function Tags() {
  const all = useAllTags();
  const [renaming, setRenaming] = useState<{ tag: string; to: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => { setError(null); try { await fn(); await all.reload(); } catch (e: any) { setError(e.message); } };
  const t = useTable(all.tags, {
    prefix: 'g.', defaultSort: 'tag', text: (x) => x.tag,
    sorts: { tag: (x) => x.tag, topics: (x) => x.topics, notes: (x) => x.notes, total: (x) => x.topics + x.notes },
    filters: { on: (x, v) => (v === 'topics' ? x.topics > 0 : x.notes > 0) },
  });
  return (
    <>
      <h1>Tags</h1>
      <p className="muted">Tags are added on a topic’s page, to the topic or to its notes. Here they can be renamed everywhere at once; renaming a tag to one that already exists merges the two. People search topics by these tags.</p>
      <Toolbar t={t} label="Search tags">
        <FilterSelect t={t} k="on" label="Used on" options={[['topics', 'Topics'], ['notes', 'Notes']]} />
      </Toolbar>
      <table className="table"><thead><tr><SortTh t={t} k="tag">Tag</SortTh><SortTh t={t} k="topics">Topics</SortTh><SortTh t={t} k="notes">Notes</SortTh><SortTh t={t} k="total">Total</SortTh><th /></tr></thead><tbody>
        {t.shown.map((x) => (
          <tr key={x.tag}>
            <td>{renaming?.tag === x.tag
              ? <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void act(async () => { await admin('PATCH', `/tags/${encodeURIComponent(x.tag)}`, { to: renaming.to }); setRenaming(null); }); }}>
                  <input aria-label={`New name for ${x.tag}`} value={renaming.to} maxLength={30} onChange={(e) => setRenaming({ ...renaming, to: e.target.value })} /><button className="btn primary">Save</button><button type="button" className="link" onClick={() => setRenaming(null)}>Cancel</button>
                </form>
              : <Link to={`/admin/topics?t.tag=${encodeURIComponent(x.tag)}`}><span className="tag">{x.tag}</span></Link>}</td>
            <td>{x.topics}</td><td>{x.notes}</td><td>{x.topics + x.notes}</td>
            <td className="nowrap"><button className="link small" onClick={() => setRenaming({ tag: x.tag, to: x.tag })}>Rename</button> · <button className="link small danger" onClick={() => { if (confirm(`Delete the tag “${x.tag}” from ${x.topics + x.notes} topics and notes?`)) void act(() => admin('DELETE', `/tags/${encodeURIComponent(x.tag)}`)); }}>Delete</button></td>
          </tr>
        ))}
      </tbody></table>
      {!t.shown.length && <p className="muted">{all.tags.length ? 'No tag matches.' : 'No tags yet.'}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
