import { useEffect, useState } from 'react';
import { Link, Route, Routes, useParams } from 'react-router-dom';
import { admin, when } from './api';
import { FilterCheck, FilterSelect, SortTh, Toolbar, useTable } from './table';

/** G14: visitors by alias only (never a name, email or account), what their browser says and what they prefer. */
export function Visitors() {
  return <Routes><Route path="/" element={<List />} /><Route path=":alias" element={<Detail />} /></Routes>;
}

interface Row {
  alias: string; firstSeen: string; lastSeen: string; visits: number; signedIn: boolean; country: string; deviceType: string | null; os: string | null; browser: string | null;
  language: string | null; timezone: string | null; installed: boolean | null; colorScheme: string | null; referrerHost: string | null; utmSource: string | null;
  topTopics: { title: string; score: number }[]; topTags: { tag: string; score: number }[]; searches: number; lastSearch: string | null;
  counts: { events: number; suggestionsShown: number; suggestionsClicked: number };
}
type Tally = { key: string; count: number }[];
interface Summary {
  visitors: number; signedIn: number; active7d: number; suggestions: { shown: number; clicked: number; rate: number };
  deviceType: Tally; os: Tally; browser: Tally; language: Tally; country: Tally; referrer: Tally; colorScheme: Tally;
  topTopics: { key: string; score: number }[]; topTags: { key: string; score: number }[]; topSearches: Tally;
}

const Bars = ({ title, rows, unit = '' }: { title: string; rows: { key: string; n: number }[]; unit?: string }) => {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="tally"><h3>{title}</h3>
      {rows.length ? <ul>{rows.slice(0, 6).map((r) => <li key={r.key}><span className="tally-key">{r.key}</span><span className="tally-bar" style={{ width: `${(r.n / max) * 100}%` }} /><span className="tally-n">{r.n}{unit}</span></li>)}</ul> : <p className="muted small">None yet.</p>}
    </div>
  );
};
const opts = (rows: Row[], f: (r: Row) => string | null): [string, string][] => [...new Set(rows.map(f).filter(Boolean) as string[])].sort().map((v) => [v, v]);

function List() {
  const [d, setD] = useState<{ summary: Summary; visitors: Row[] } | null>(null);
  useEffect(() => { void admin<{ summary: Summary; visitors: Row[] }>('GET', '/visitors').then(setD); }, []);
  const rows = d?.visitors ?? [];
  const t = useTable(rows, {
    prefix: 'v.', defaultSort: '-lastSeen',
    text: (r) => [r.alias, r.country, r.deviceType, r.os, r.browser, r.language, r.timezone, r.referrerHost, r.utmSource, r.lastSearch, ...r.topTopics.map((x) => x.title), ...r.topTags.map((x) => x.tag)].filter(Boolean).join(' '),
    sorts: { alias: (r) => r.alias, lastSeen: (r) => r.lastSeen, firstSeen: (r) => r.firstSeen, visits: (r) => r.visits, device: (r) => `${r.deviceType} ${r.os} ${r.browser}`, language: (r) => r.language ?? '', country: (r) => r.country, interest: (r) => r.topTopics[0]?.title ?? '￿', searches: (r) => r.searches, clicks: (r) => r.counts.suggestionsClicked },
    filters: { device: (r, v) => r.deviceType === v, os: (r, v) => r.os === v, browser: (r, v) => r.browser === v, country: (r, v) => r.country === v, language: (r, v) => r.language === v, signedIn: (r) => r.signedIn, installed: (r) => !!r.installed },
  });
  if (!d) return <p className="muted" aria-busy="true">Loading…</p>;
  const s = d.summary;
  const tally = (x: Tally) => x.map((r) => ({ key: r.key, n: r.count }));
  return (
    <>
      <h1>Visitors</h1>
      <p className="muted">Each row is one browser, by a made-up alias. Names, emails and account ids are never shown here. People are told about this on their first visit and can turn it off, which deletes their row. Used only to suggest topics and to see which topics help which people.</p>
      <div className="stat-row">
        <div className="stat"><strong>{s.visitors}</strong><span>visitors</span></div>
        <div className="stat"><strong>{s.active7d}</strong><span>active in 7 days</span></div>
        <div className="stat"><strong>{s.signedIn}</strong><span>signed in</span></div>
        <div className="stat"><strong>{s.suggestions.rate}%</strong><span>suggestions tapped ({s.suggestions.clicked} of {s.suggestions.shown})</span></div>
      </div>
      <div className="tallies">
        <Bars title="Interest in topics" rows={s.topTopics.map((r) => ({ key: r.key, n: r.score }))} />
        <Bars title="Interest in tags" rows={s.topTags.map((r) => ({ key: r.key, n: r.score }))} />
        <Bars title="Searches" rows={tally(s.topSearches)} />
        <Bars title="Device" rows={tally(s.deviceType)} />
        <Bars title="System" rows={tally(s.os)} />
        <Bars title="Browser" rows={tally(s.browser)} />
        <Bars title="Language" rows={tally(s.language)} />
        <Bars title="Country" rows={tally(s.country)} />
        <Bars title="Arrived from" rows={tally(s.referrer)} />
      </div>
      <Toolbar t={t} label="Search visitors (alias, device, place, topics, tags, searches)">
        <FilterSelect t={t} k="device" label="Device" options={opts(rows, (r) => r.deviceType)} />
        <FilterSelect t={t} k="os" label="System" options={opts(rows, (r) => r.os)} />
        <FilterSelect t={t} k="browser" label="Browser" options={opts(rows, (r) => r.browser)} />
        <FilterSelect t={t} k="language" label="Language" options={opts(rows, (r) => r.language)} />
        <FilterSelect t={t} k="country" label="Country" options={opts(rows, (r) => r.country)} />
        <FilterCheck t={t} k="signedIn" label="Signed in" />
        <FilterCheck t={t} k="installed" label="App installed" />
      </Toolbar>
      <table className="table"><thead><tr>
        <SortTh t={t} k="alias">Visitor</SortTh><SortTh t={t} k="lastSeen">Last seen</SortTh><SortTh t={t} k="visits">Visits</SortTh><SortTh t={t} k="device">Device</SortTh>
        <SortTh t={t} k="language">Language</SortTh><SortTh t={t} k="country">Country</SortTh><SortTh t={t} k="interest">Top interests</SortTh><SortTh t={t} k="searches">Searches</SortTh><SortTh t={t} k="clicks">Suggestions tapped</SortTh>
      </tr></thead><tbody>
        {t.shown.map((r) => (
          <tr key={r.alias}>
            <td><Link to={r.alias}><code>{r.alias}</code></Link>{r.signedIn && <span className="badge">signed in</span>}</td>
            <td className="small">{when(r.lastSeen)}</td><td>{r.visits}</td>
            <td className="small">{[r.deviceType, r.os, r.browser].filter(Boolean).join(' · ')}{r.installed ? ' · app' : ''}</td>
            <td className="small">{r.language ?? '—'}</td><td>{r.country}</td>
            <td className="small">{r.topTopics.map((x) => x.title).join(', ') || '—'}{r.topTags.length > 0 && <span className="tags">{r.topTags.map((x) => <span key={x.tag} className="tag">{x.tag}</span>)}</span>}</td>
            <td className="small">{r.searches}{r.lastSearch ? ` · “${r.lastSearch}”` : ''}</td>
            <td>{r.counts.suggestionsClicked} / {r.counts.suggestionsShown}</td>
          </tr>
        ))}
      </tbody></table>
      {!t.shown.length && <p className="muted">{rows.length ? 'No visitor matches.' : 'No visitors yet.'}</p>}
    </>
  );
}

const SIGNAL_NAMES: Record<string, string> = {
  language: 'Language', languages: 'Languages', timezone: 'Time zone', utcOffsetMin: 'UTC offset (min)', localHour: 'Local hour of last visit', deviceType: 'Device', os: 'System', browser: 'Browser', browserVersion: 'Browser version',
  platform: 'Platform', mobile: 'Mobile', brands: 'Browser brands', model: 'Model', platformVersion: 'Platform version', architecture: 'Architecture', screenW: 'Screen width', screenH: 'Screen height',
  viewportW: 'Window width', viewportH: 'Window height', pixelRatio: 'Pixel ratio', colorDepth: 'Colour depth', orientation: 'Orientation', colorScheme: 'Light or dark', reducedMotion: 'Reduced motion',
  contrastMore: 'More contrast', forcedColors: 'Forced colours', cores: 'CPU cores', memoryGb: 'Memory (GB)', touchPoints: 'Touch points', coarsePointer: 'Touch screen', connection: 'Connection',
  saveData: 'Data saver', installed: 'App installed', notifications: 'Notifications', cookies: 'Cookies', doNotTrack: 'Do Not Track', gpc: 'Global Privacy Control', referrerHost: 'Arrived from',
  utmSource: 'Campaign source', utmMedium: 'Campaign medium', utmCampaign: 'Campaign', landingPath: 'First page',
};
const show = (v: unknown) => (typeof v === 'boolean' ? (v ? 'yes' : 'no') : Array.isArray(v) ? v.join(', ') : String(v));

function Detail() {
  const { alias } = useParams();
  const [v, setV] = useState<(Row & { signals: Record<string, unknown>; topics: { title: string; score: number }[]; tags: { tag: string; score: number }[]; searchList: { words: string; at: string }[]; suggestions: { title: string; reason: string; score: number }[] }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { admin<any>('GET', `/visitors/${alias}`).then(setV).catch((e) => setError(e.message)); }, [alias]);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!v) return <p className="muted" aria-busy="true">Loading…</p>;
  return (
    <>
      <p className="small"><Link to="/admin/visitors">← Visitors</Link></p>
      <h1><code>{v.alias}</code></h1>
      <p className="muted">First seen {when(v.firstSeen)} · last seen {when(v.lastSeen)} · {v.visits} {v.visits === 1 ? 'visit' : 'visits'} · {v.signedIn ? 'signed in' : 'not signed in'} · {v.country}</p>
      <div className="tallies">
        <div className="tally"><h3>Topics</h3>{v.topics.length ? <ul className="plain">{v.topics.map((x) => <li key={x.title}>{x.title} <span className="muted small">{x.score}</span></li>)}</ul> : <p className="muted small">None yet.</p>}</div>
        <div className="tally"><h3>Tags</h3>{v.tags.length ? <span className="tags">{v.tags.map((x) => <span key={x.tag} className="tag">{x.tag} {x.score}</span>)}</span> : <p className="muted small">None yet.</p>}</div>
        <div className="tally"><h3>Searches</h3>{v.searchList.length ? <ul className="plain">{v.searchList.map((x) => <li key={x.words + x.at}>“{x.words}” <span className="muted small">{when(x.at)}</span></li>)}</ul> : <p className="muted small">None.</p>}</div>
        <div className="tally"><h3>Would be suggested now</h3>{v.suggestions.length ? <ol>{v.suggestions.map((x) => <li key={x.title}>{x.title} <span className="muted small">— {x.reason}</span></li>)}</ol> : <p className="muted small">Nothing to suggest.</p>}</div>
      </div>
      <h2>What the browser says</h2>
      <table className="table"><tbody>
        {Object.entries(v.signals).filter(([, val]) => val !== '' && val !== null && !(Array.isArray(val) && !val.length)).map(([k, val]) => <tr key={k}><th>{SIGNAL_NAMES[k] ?? k}</th><td>{show(val)}</td></tr>)}
      </tbody></table>
    </>
  );
}
