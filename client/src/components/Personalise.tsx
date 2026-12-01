import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { markNoticeSeen, noticeSeen, onPersonaliseChange, personaliseOn, sendSignals, setPersonalise, suggestions, track, type Suggestion } from '../lib/insights';

/** First visit: what is used and why, with OK and Turn off. */
export function PersonaliseNotice() {
  const [show, setShow] = useState(() => !noticeSeen());
  useEffect(() => { void sendSignals(); }, []);
  if (!show) return null;
  return (
    <div className="personalise-notice" role="region" aria-label="How suggestions work">
      <p>We use this device’s settings (language, time zone, screen) and what you look at here to suggest topics. It is only for your suggestions and is never sold or shared. <Link to="/privacy#suggestions">More</Link></p>
      <div className="actions left">
        <button className="btn primary" onClick={() => { markNoticeSeen(); setShow(false); }}>OK</button>
        <button className="btn secondary" onClick={() => { void setPersonalise(false); setShow(false); }}>Turn off</button>
      </div>
    </div>
  );
}

/** On / off switch (privacy page, My notes). Off deletes what was kept for this browser and account. */
export function PersonaliseSwitch() {
  const [on, setOn] = useState(personaliseOn);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => onPersonaliseChange(() => setOn(personaliseOn())), []);
  return (
    <div className="personalise-switch">
      <label className="check"><input type="checkbox" checked={on} onChange={async (e) => { const v = e.target.checked; await setPersonalise(v); setOn(v); setNote(v ? 'Suggestions are on.' : 'Suggestions are off, and what we kept for them has been deleted.'); }} /><span>Suggest topics from this device and what I do here</span></label>
      {note && <p className="small" role="status">{note}</p>}
    </div>
  );
}

/** "Suggested for you": up to three topics, each with the main reason. Nothing shows when it is off. */
export function Suggestions({ onPick, refresh = 0, title = 'Suggested for you' }: { onPick: (s: Suggestion) => void; refresh?: number; title?: string }) {
  const [list, setList] = useState<Suggestion[]>([]);
  const [on, setOn] = useState(personaliseOn);
  useEffect(() => onPersonaliseChange(() => setOn(personaliseOn())), []);
  useEffect(() => {
    if (!on) { setList([]); return; }
    let live = true;
    void suggestions().then((s) => { if (!live) return; setList(s); if (s.length) track({ type: 'suggestion_shown' }); });
    return () => { live = false; };
  }, [on, refresh]);
  if (!list.length) return null;
  return (
    <section className="suggestions" aria-labelledby="sugg-h">
      <h2 id="sugg-h">{title}</h2>
      <div className="cards">
        {list.map((s) => (
          <button key={s.id} className="card" onClick={() => { track({ type: 'suggestion_click', topicId: s.id }); onPick(s); }}>
            <strong>{s.title}</strong><span>{s.description}</span><em className="small">{s.reason}</em>
          </button>
        ))}
      </div>
      <p className="small muted">Suggestions use this device and what you do here. <Link to="/privacy#suggestions">Change this</Link></p>
    </section>
  );
}
