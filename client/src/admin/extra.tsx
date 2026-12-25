import type { AdminPage } from './Admin';
import { Proofs } from './Proofs';
import { Topics } from './Topics';
import { Orders } from './Orders';
import { JournalStats } from './JournalStats';
import { Groups } from './Groups';
import { Tags } from './Tags';
import { Visitors } from './Visitors';
import { Campaigns } from './Campaigns';

/** Pages added by later steps (referral proofs, topics; orders and journal stats follow). */
export const EXTRA_PAGES: AdminPage[] = [
  { path: 'proofs', title: 'Social posts', min: 'support', element: () => <Proofs /> },
  { path: 'topics', title: 'Topics', min: 'editor', element: () => <Topics /> },
  { path: 'tags', title: 'Tags', min: 'editor', element: () => <Tags /> },
  { path: 'groups', title: 'Groups', min: 'editor', element: () => <Groups /> },
  { path: 'orders', title: 'Orders', min: 'viewer', element: () => <Orders /> },
  { path: 'journal', title: 'Journal', min: 'viewer', element: () => <JournalStats /> },
  { path: 'visitors', title: 'Visitors', min: 'viewer', element: () => <Visitors /> },
  { path: 'campaigns', title: 'Campaign links', min: 'viewer', element: (me) => <Campaigns me={me} /> },
];
