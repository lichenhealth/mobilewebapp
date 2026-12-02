// Retake every app screenshot the marketing site (lichen.health) shows, from
// the LIVE platform, into public/screens/. Founder 2026-12-01: "automatically
// retake and update any screenshots that are live across Lichen's website,
// including the About page, to reflect updates to the platform."
//
//   NODE_USE_ENV_PROXY=1 node scripts/screens/recapture.cjs [name ...]
//
// Needs SUPABASE_SERVICE_ROLE_KEY in the environment (mints sessions for the
// demo and test accounts — never a password). Python3 + Pillow crops/encodes.
// Every job is READ-ONLY: it opens a page and photographs it, nothing is
// clicked that writes. Accounts:
//   T      galyn+claudetest@lichen.health — the standing test account
//   FOUNDER galyn@lichen.health — her own WOW board (scores only), and the Station 12
//          example conversation in her calendar brain, with her permission (2026-12-01).
//          Never her care team, entries, or anything else.
//   demo   the private /about demo world (supabase/about_demo_world.sql)
//   guest  signed out
// After a run: LOOK at every image before committing (a harness glitch looks
// like a platform bug), then copy nothing — /about and the project pages read
// /screens/* straight from this repo's public/, so pushing main is the deploy.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const SB = 'https://mjqnaevertyzgjlpwynr.supabase.co';
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const OUT = path.join(__dirname, '../../public/screens');
const TMP = fs.mkdtempSync(path.join(require('os').tmpdir(), 'screens-'));
const T = 'galyn+claudetest@lichen.health';
const S = (n) => 'de400002-0000-4000-a000-00000000000' + n;
const M = (n) => 'de400001-0000-4000-a000-0000000000' + String(n).padStart(2, '0');
// Notification counts stay out of photos — the top bar's SECTION badge is design, keep it.
const HIDE = '[class*="badge"]:not(.top-bar__section-badge),.feed-card__demo,.ex-bubble,.install-prompt,.brainc__fab,.guidec,.presence-prompt,.consent-bubble,[class*="cbub"]{display:none!important}';

// about = the /about phones: 390×812 @2x, JPEG. site = project pages: 390×844 @2x, PNG.
const JOBS = [
  { name: 'about-grange', as: T, path: '/spaces/' + S(1) },
  { name: 'about-trail-crew', as: T, path: '/spaces/' + S(2) },
  // The steward, wearing the Foundation's hat (founder 2026-12-01): its logo in the corner.
  // Founder 2026-12-01: the steward's hat stays (top-right), but the admin toggle and the change-photo button aren't part of the story.
  { name: 'about-huachuma', as: 'paloma.about@demo.lichen.health', actAs: S(4), path: '/spaces/' + S(4), hide: '.view-toggle-row,.ppage__ava-solo,.ava-edit' },
  // Rosa on her own page (founder 2026-12-02: her face in the corner, not the test account's).
  { name: 'about-rosa', as: 'rosa.about@demo.lichen.health', path: '/members/' + M(1), hide: '.view-toggle-row,.ava-edit,.ppage__ava-solo' },
  // Tango's Concierge, seen by her steward — the founder herself (2026-12-02: "maybe I
  // should be Tango's steward as Galyn"), so "Steward: Galyn Burke" rides under Tango.
  { name: 'about-rick', as: 'galyn@lichen.health', path: '/concierge/client/de400001-0000-4000-a000-000000000018/chat' },
  // Stillwater as its steward Bea, wearing its hat, on its own feed (founder 2026-12-02).
  { name: 'about-stillwater', as: 'bea.about@demo.lichen.health', actAs: S(3), path: '/spaces/' + S(3), hide: '.view-toggle-row,.ava-edit,.ppage__ava-solo,.ppage__utility' },
  // Founder 2026-12-01: Countryman as a member sees it inside Lichen, not its public website.
  { name: 'about-countryman', as: T, path: '/countrymanstables' },
  // Kai Nakamura, steward of the Eagle Cohort (curanderismo), wearing its hat (founder 2026-12-01):
  // the jars conversation is his — AI for errands, never for the teachings.
  { name: 'about-brain', as: 'kai.about@demo.lichen.health', actAs: S(6), path: '/assistant/feed?thread=general&convo=de400006-0000-4000-a000-000000000001' },
  { name: 'about-brain-care', as: T, path: '/assistant/feed?thread=concierge&convo=de400006-0000-4000-a000-000000000002' },
  // The founder IS the therapist organizing the retreat (2026-12-01): her account, a conversation
  // in her calendar brain titled "Station 12 retreat (website example)".
  { name: 'about-station12', as: 'galyn@lichen.health', actAs: S(5), path: '/assistant/feed?thread=calendar&convo=de400006-0000-4000-a000-000000000006', fromEnd: { n: 1, top: 226 } },
  { name: 'about-ruby', as: 'ruby.about@demo.lichen.health', path: '/assistant/feed?thread=general&convo=de400006-0000-4000-a000-000000000004', fromEnd: { n: 2, top: 258 } },
  // The artisan's OWN assistant (founder 2026-12-01): open with the conversation's title row under the top bar.
  { name: 'about-table-brain', as: 'marco.about@demo.lichen.health', path: '/assistant/feed?thread=market&convo=de400006-0000-4000-a000-000000000005' },
  { name: 'community-grange', kind: 'site', as: T, path: '/spaces/' + S(1) },
  { name: 'platform-home', kind: 'site', as: T, path: '/home' },
  { name: 'community-event', kind: 'site', as: T, path: '/events/de400005-0000-4000-a000-000000000003' },
  // The test account's statement carries harness rows memo'd TEST — never in a photo.
  { name: 'currentcy-wallet', kind: 'site', as: T, path: '/currentcy', dropRows: { sel: '.curc__entry', text: 'TEST' } },
  { name: 'care-team', kind: 'site', as: T, path: '/concierge/team' },
  { name: 'concierge-koc', kind: 'site', as: T, path: '/concierge/koc', kocWeek: 'Sep 21' },
  { name: 'concierge-wow', kind: 'site', as: 'galyn@lichen.health', path: '/concierge' },
  { name: 'countryman-stables', kind: 'site', as: null, path: '/countrymanstables' },
  { name: 'booking-public', kind: 'site', as: null, path: '/book/galyn' },
];

async function mint(email) {
  const h = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
  const g = await (await fetch(`${SB}/auth/v1/admin/generate_link`, { method: 'POST', headers: h, body: JSON.stringify({ type: 'magiclink', email }) })).json();
  const v = await (await fetch(`${SB}/auth/v1/verify`, { method: 'POST', headers: h, body: JSON.stringify({ type: 'magiclink', token_hash: g.hashed_token || g.properties?.hashed_token }) })).json();
  if (!v.access_token) throw new Error('mint failed for ' + email);
  return v;
}

async function context(browser, email, height, actAs) {
  const ctx = await browser.newContext({ viewport: { width: 390, height }, deviceScaleFactor: 2, timezoneId: 'America/Denver', locale: 'en-US' });
  // The agent proxy resets Chromium's TLS to supabase.co — relay those through Node.
  await ctx.route(/mjqnaevertyzgjlpwynr\.supabase\.co/, async (route) => {
    const r = route.request();
    try {
      const headers = { ...r.headers() }; delete headers.host;
      const res = await fetch(r.url(), { method: r.method(), headers, body: ['GET', 'HEAD'].includes(r.method()) ? undefined : r.postDataBuffer() });
      const rh = {}; res.headers.forEach((v, k) => { if (!['content-encoding', 'content-length', 'transfer-encoding'].includes(k)) rh[k] = v; });
      rh['access-control-allow-origin'] = '*';
      await route.fulfill({ status: res.status, headers: rh, body: Buffer.from(await res.arrayBuffer()) });
    } catch { await route.abort(); }
  });
  const page = await ctx.newPage();
  await page.goto('https://lichen.health/privacy', { waitUntil: 'domcontentloaded' });
  const sess = email ? await mint(email) : null;
  await page.evaluate(([v, hat]) => {
    localStorage.setItem('lichen.introSeen', '1');
    if (v) localStorage.setItem('sb-mjqnaevertyzgjlpwynr-auth-token', JSON.stringify(v));
    // The acting hat is a BARE space id under lichen.actingAs.<uid>.
    if (v && hat) localStorage.setItem('lichen.actingAs.' + v.user.id, hat);
  }, [sess, actAs || null]);
  return { ctx, page };
}

async function shoot(browser, job) {
  const site = job.kind === 'site';
  // /about phones: 390×796 so PhoneShot's status bar + home strip keep 390:844
  // with the app's own bottom nav whole (founder 2026-12-01). Project pages: 844.
  const { ctx, page } = await context(browser, job.as, site ? 844 : 796, job.actAs);
  await page.goto('https://lichen.health' + job.path, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(job.path.startsWith('/assistant') ? 13000 : 9000);
  await page.addStyleTag({ content: HIDE });
  if (job.hide) await page.addStyleTag({ content: job.hide + '{display:none!important}' });
  if (job.kocWeek) {
    for (let i = 0; i < 60; i++) {
      const lbl = await page.locator('.koc__planlbl').first().textContent().catch(() => '');
      if (lbl && lbl.includes(job.kocWeek)) break;
      await page.locator('button[aria-label^="Previous"]').last().click();
      await page.waitForTimeout(700);
    }
    await page.waitForTimeout(2500);
  }
  if (job.dropRows) await page.evaluate(({ sel, text }) => { document.querySelectorAll(sel).forEach((e) => { if (e.textContent.includes(text)) e.remove(); }); }, job.dropRows);
  // Frame the conversation on its Nth-from-last entry, its top just under the header.
  if (job.fromEnd) await page.evaluate(([n, off]) => { const all = document.querySelectorAll('.afeed__entry'); const el = all[all.length - n]; const r = document.getElementById('root'); if (el && r) r.scrollTop += el.getBoundingClientRect().top - off; }, [job.fromEnd.n, job.fromEnd.top]);
  if (job.firstEntry) await page.evaluate(([off, sel]) => { const el = document.querySelector(sel); const r = document.getElementById('root'); if (el && r) r.scrollTop += el.getBoundingClientRect().top - off; }, [job.firstEntry, job.anchor || '.afeed__entry']);
  if (job.scrollTo) await page.evaluate(({ sel, src, offset }) => { const re = new RegExp(src, 'i'); const h = [...document.querySelectorAll(sel)].find((e) => re.test(e.textContent)); const r = document.getElementById('root'); if (h && r) r.scrollTo(0, h.getBoundingClientRect().top + r.scrollTop - offset); }, { sel: job.scrollTo.sel, src: job.scrollTo.text.source, offset: job.scrollTo.offset });
  await page.waitForTimeout(900);
  const raw = path.join(TMP, job.name + '.png');
  await page.screenshot({ path: raw });
  await ctx.close();
  const dest = path.join(OUT, job.name + (site ? '.png' : '.jpg'));
  const py = site
    ? `from PIL import Image; Image.open(${JSON.stringify(raw)}).save(${JSON.stringify(dest)}, optimize=True)`
    : `from PIL import Image; Image.open(${JSON.stringify(raw)}).convert('RGB').save(${JSON.stringify(dest)}, quality=84, optimize=True, progressive=True)`;
  execFileSync('python3', ['-c', py]);
  return dest;
}

(async () => {
  if (!KEY) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not set');
  const only = process.argv.slice(2);
  const exe = ['/opt/pw-browsers/chromium', '/opt/pw-browsers/chromium-1194/chrome-linux/chrome'].find((p) => fs.existsSync(p) && fs.statSync(p).isFile());
  const browser = await chromium.launch({ executablePath: exe, proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost' } : undefined });
  let failed = 0;
  for (const job of JOBS) {
    if (only.length && !only.includes(job.name)) continue;
    try { console.log('ok', path.relative(process.cwd(), await shoot(browser, job))); }
    catch (e) { failed++; console.error('FAILED', job.name, e.message); }
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
