import { Link } from 'react-router-dom';
import { PersonaliseSwitch } from '../components/Personalise';

export function Privacy() {
  return (
    <article className="prose">
      <h1>Privacy</h1>
      <h2>What we keep</h2>
      <ul>
        <li><strong>Your name and email from Google or Zoho</strong>, so you can sign in. They stay with this site and are never sent to the notification service, which knows you only by a random id.</li>
        <li><strong>The topics, days and times you chose</strong>, and your timezone, so notes arrive when you asked.</li>
        <li><strong>This browser's push address</strong>, which is how a note reaches you. It works only for this site.</li>
        <li><strong>What happened to each note</strong>: sent, shown, opened, closed, and any rating or comment you gave. We use this to improve the notes and to work out your level.</li>
        <li><strong>Your journal</strong>, encrypted with a key that is unique to you. Nobody else can read it, including the people who run this site; they see only how many entries exist and when.</li>
        <li><strong>Referrals</strong>: when someone opens your link, a random id for their browser (not who they are), so each device counts once.</li>
        <li><strong>For topic suggestions</strong> (see below): what this browser tells every site (language, time zone, device and browser type, screen size, display and accessibility settings, connection type, how you arrived) and what you do here (topics you look at, search for, choose and follow).</li>
        <li><strong>Which of our links brought you</strong>, if you arrived through one (for example from a post or a message): we count visits through each link without knowing who visited, and note the link on your account if you sign up within 30 days, so we can see which places help people find us. It is never shared. A browser that sends Global Privacy Control is only counted, not noted on the account.</li>
        <li><strong>Purchases</strong>: what you bought, the amount and when. Payments are handled by Razorpay; we never see your card, UPI or bank details.</li>
      </ul>
      <h2>What we do not do</h2>
      <ul>
        <li>No advertising, and no third-party analytics scripts.</li>
        <li>We do not sell or share your data.</li>
        <li>The topic you choose can say something personal about you. We treat it as sensitive and keep it only to send your notes.</li>
      </ul>
      <h2>Your choices</h2>
      <ul>
        <li>Pause, change or stop your notes at any time under <Link to="/manage">My notes</Link>.</li>
        <li>Export or delete your whole journal at any time on the <Link to="/journal">Journal</Link> page.</li>
        <li><strong>Erase my data</strong> on My notes deletes your account, schedule, device, journal and history from both systems, immediately. Records of purchases are kept for accounting, without your name or email.</li>
        <li>You can also turn notifications off for this site in your browser's settings.</li>
      </ul>
      <h2 id="suggestions">Topic suggestions</h2>
      <p>To suggest topics that may help you, this site uses what your browser tells every site it visits (language, time zone, device and browser type and version, screen size, light or dark mode, reduced-motion and contrast settings, connection type, whether the app is installed, the page that sent you) and what you do here: the topics you look at, the words and tags you search for, and the topics you choose and follow. A random id kept by this browser (and a cookie holding the same id) ties these together. If you are signed in, they are linked to your account so suggestions follow you; they are never shown to staff with your name or email.</p>
      <p>We use this only for your suggestions and to understand, in general, which topics help which people. It is <strong>never sold or shared</strong>, and we do not use techniques that identify a device without asking (no canvas, audio or font fingerprinting). If your browser sends Global Privacy Control, suggestions start off.</p>
      <p>Turn it off here at any time; turning it off deletes what was kept for this browser and your account.</p>
      <PersonaliseSwitch />
      <h2>Retention</h2>
      <p>Send records are removed after 180 days and activity records after 400 days, or immediately when you erase your data. What is kept for suggestions is deleted a year after your last visit, when you turn suggestions off, or when you erase your data.</p>
      <p>Questions: <Link to="/contact">contact us</Link>.</p>
    </article>
  );
}
