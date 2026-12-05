import './Privacy.css';

/** Privacy policy — plain language, honestly Lichen. Publicly reachable
 *  (Google OAuth verification requires it at a stable URL). DRAFT reviewed
 *  and approved by the founder before merge. */
export default function Privacy() {
  return (
    <div className="privacy">
      <header className="privacy__head">
        <p className="eyebrow">Lichen · Privacy</p>
        <h1 className="privacy__title"><span className="display-italic">How we hold your information</span></h1>
        <p className="privacy__updated">Last updated December 5, 2026</p>
      </header>

      <section className="privacy__sec">
        <h2>The short version</h2>
        <p>
          Lichen exists to help a community care for each other — not to monetize
          attention. We don&rsquo;t sell your data, we don&rsquo;t show ads, and we
          don&rsquo;t let third-party trackers watch you. What you share is held for
          one purpose: making the community work.
        </p>
      </section>

      <section className="privacy__sec">
        <h2>What we collect</h2>
        <ul>
          <li><strong>Your account</strong> — name, email, phone (if you add one), and profile details you write.</li>
          <li><strong>What you create</strong> — posts, messages, events, listings, and care-team content you choose to share.</li>
          <li><strong>Your location, on your terms</strong> — only if you add a home location, and only shown to others at the level you choose (hidden, state, county, town, or exact), per audience. The default is hidden.</li>
          <li><strong>Calendar information</strong> — only if you connect an external calendar. See the calendar section below.</li>
          <li><strong>Payments</strong> — handled by Stripe; Lichen never sees or stores your card number.</li>
        </ul>
      </section>

      <section className="privacy__sec">
        <h2>How it&rsquo;s used</h2>
        <p>
          To run Lichen: showing your posts to the audiences you picked, delivering
          messages, powering scheduling and availability, sending the emails you&rsquo;d
          expect (invitations, account notices), and keeping the community safe.
          Trust and recommendation signals stay private to the people who make
          them — there are no public counts or leaderboards, by design.
        </p>
      </section>

      <section className="privacy__sec">
        <h2>Connected calendars &amp; Google user data</h2>
        <p>
          If you connect a calendar (Google or another provider), Lichen reads your
          events solely to compute your busy times and show your own schedule to
          you. Other members only ever see &ldquo;busy&rdquo; — never event names,
          descriptions, or attendees. Calendar data is not used for advertising,
          not sold, and not shared.
        </p>
        <p>
          Lichen&rsquo;s use of information received from Google APIs adheres to the{' '}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">
            Google API Services User Data Policy
          </a>, including its Limited Use requirements. Disconnecting a calendar
          deletes its imported data immediately.
        </p>
      </section>

      <section className="privacy__sec" id="extension">
        <h2>The Lichen browser extension</h2>
        <p>
          The optional Lichen extension for Chrome, Edge and Brave shows you a coupon
          code when you shop on the website of a store you hold a Lichen coupon for.
          It downloads only your own coupon list, using a key that can read nothing
          else in your account. To know when you&rsquo;re on a store&rsquo;s site it
          looks at the address of the tab you&rsquo;re on — and that comparison
          happens entirely inside your browser. The sites you visit are never sent
          to Lichen or to anyone else, never stored by us, and never used for
          advertising.
        </p>
        <p>
          The extension keeps your coupon list and its key in your browser&rsquo;s
          own storage. Disconnect it from Profile &rarr; Connections (or remove the
          extension) and the key stops working at once.
        </p>
      </section>

      <section className="privacy__sec" id="bank">
        <h2>Linking a bank or credit card</h2>
        <p>
          You can choose to link a bank or credit card account to your budget on
          Lichen. Linking goes through <strong>Plaid</strong>, a service banks and
          apps use to connect accounts. You sign in to your bank on Plaid&rsquo;s
          own screen — your bank username and password go to your bank, never to
          Lichen, and we never see or store them.
        </p>
        <p>
          Once linked, Lichen receives <strong>read-only</strong> information: the
          names and last four digits of your accounts, their balances, and your
          transactions (date, amount, the merchant&rsquo;s name and Plaid&rsquo;s
          category). We use it for one thing — to fill in your budget, so purchases
          land on the right line without you typing them. Lichen cannot move money,
          make payments or open anything in your accounts.
        </p>
        <p>
          This information is visible only to you. It is never shown to other
          members, never sold, never used for advertising, and never used to decide
          who receives gifts or subsidies. Your AI Partner reads it only when your
          Exchange (Current-cy) AI switch is on and you ask about your money; turn
          that switch off and it reads none of it. The connection key Plaid gives
          us is stored where no person or app screen can read it.
        </p>
        <p>
          You can leave any account out, or disconnect a bank at any time from
          Exchange &rarr; Where your money lives. Disconnecting tells Plaid to end
          the connection and deletes the accounts, balances and transactions
          Lichen brought over. You can
          also review and end connections from Plaid&rsquo;s own portal at{' '}
          <a href="https://my.plaid.com" target="_blank" rel="noreferrer">my.plaid.com</a>.
          Plaid&rsquo;s handling of your information is described in{' '}
          <a href="https://plaid.com/legal/#end-user-privacy-policy" target="_blank" rel="noreferrer">
            its end user privacy policy
          </a>.
        </p>
      </section>

      <section className="privacy__sec">
        <h2>Care information</h2>
        <p>
          Care-team boards and conversations can hold sensitive wellbeing
          information. That content is visible only to you and the care team you
          approve, protected by per-row access rules in our database. Lichen is a
          community-care tool, not a medical record system or HIPAA-covered entity.
        </p>
      </section>

      <section className="privacy__sec">
        <h2>Who touches the data</h2>
        <p>
          Lichen runs on carefully chosen infrastructure that processes data on our
          instructions: <strong>Supabase</strong> (database &amp; auth),{' '}
          <strong>Vercel</strong> (hosting), <strong>Stripe</strong> (payments),{' '}
          <strong>Plaid</strong> (bank linking, only if you choose it),{' '}
          <strong>Resend</strong> (email delivery), and <strong>Mapbox</strong>{' '}
          (maps &amp; address lookup). None of them may use your content for their
          own purposes. There are no analytics trackers or advertising networks in
          the app.
        </p>
      </section>

      <section className="privacy__sec">
        <h2>Your controls</h2>
        <ul>
          <li>Location, calendar, and content visibility are governed by per-audience rules you set — the most specific rule always wins, and excludes beat includes.</li>
          <li>You can edit or delete your posts, remove connected calendars, and withdraw trust at any time.</li>
          <li>To delete your account and its data, write to <a href="mailto:connect@lichen.health">connect@lichen.health</a> — deletion is honored promptly and cascades through your content.</li>
        </ul>
      </section>

      <section className="privacy__sec">
        <h2>Questions</h2>
        <p>
          Write to <a href="mailto:connect@lichen.health">connect@lichen.health</a>.
          A person answers.
        </p>
      </section>
    </div>
  );
}
