import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { SessionProvider } from './lib/session';
import { ns } from './lib/ns';
import { campaignFromUrl, rememberCampaign } from './lib/device';
import { Layout } from './components/Layout';
import { Landing } from './pages/Landing';
import { Onboard } from './pages/Onboard';
import { Manage } from './pages/Manage';
import { Quote } from './pages/Quote';
import { Privacy } from './pages/Privacy';
import { Next } from './pages/Next';
import { SignInPage } from './pages/SignInPage';
import { Growth, Referral } from './pages/Growth';
import { OwnTopic } from './pages/OwnTopic';
import { MockCheckout, Upgrade, UpgradeDone } from './pages/Upgrade';
import { Journal } from './pages/Journal';
import { Contact, Pricing, Refunds, Terms } from './pages/Legal';

// The admin is loaded only when someone opens it.
const Admin = lazy(() => import('./admin/Admin'));
import './styles.css';

// Deep link restored by 404.html on static hosts without rewrite rules.
const redirect = sessionStorage.getItem('hmo_redirect');
if (redirect) { sessionStorage.removeItem('hmo_redirect'); history.replaceState(null, '', redirect); }

// Keep the browser's install prompt so the quote page can offer it later.
// G16: arriving through a campaign link: remember it (30 days) and count one anonymous visit per browser session.
{
  const c = campaignFromUrl(location.href);
  if (c) {
    rememberCampaign(c);
    let first = true; try { first = !sessionStorage.getItem('hmo_hit'); sessionStorage.setItem('hmo_hit', '1'); } catch { /* ignore */ }
    const API = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
    if (first) void fetch(`${API}/api/campaigns/hit`, { method: 'POST', credentials: API ? 'include' : 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c) }).catch(() => undefined);
  }
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); (window as any).__hmoInstall = e; window.dispatchEvent(new Event('hmo-installable')); });
window.addEventListener('appinstalled', () => { void ns.track('installed', {}, { signedIn: true }); });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <Layout>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/start" element={<Onboard />} />
            <Route path="/manage" element={<Manage />} />
            <Route path="/n/:deliveryId" element={<Quote />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/next/:id" element={<Next />} />
            <Route path="/signin" element={<SignInPage />} />
            <Route path="/growth" element={<Growth />} />
            <Route path="/r/:code" element={<Referral />} />
            <Route path="/my-topic" element={<OwnTopic />} />
            <Route path="/pricing" element={<Pricing />} />
            <Route path="/refunds" element={<Refunds />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/journal" element={<Journal />} />
            <Route path="/journal/new" element={<Journal />} />
            <Route path="/upgrade" element={<Upgrade />} />
            <Route path="/upgrade/done" element={<UpgradeDone />} />
            <Route path="/upgrade/mock/:id" element={<MockCheckout />} />
            <Route path="/admin/*" element={<Suspense fallback={<p className="muted">Loading…</p>}><Admin /></Suspense>} />
            <Route path="*" element={<Landing />} />
          </Routes>
        </Layout>
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
