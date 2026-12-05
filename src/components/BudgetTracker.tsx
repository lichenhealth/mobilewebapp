import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from './Icon';
import { numericAmount } from '../lib/ledgerApi';
import {
  BudgetItem, BudgetEntry, MetManner, Received, FitPost, Standing, StandingCadence,
  listEntries, addEntry, removeEntry, listUncountedReceived, listOpenOfferings, mannerOfMode,
  listStanding, addStanding, receiptsAsEntries, watchBudgetLine, myWatchedLines, endStanding, removeStanding, standingAsEntries, standingDates, cadenceWord,
} from '../lib/budgetApi';
import { envelopeKind, bestEnvelope, LIFE_ORDER, LIFE_STARTERS, lineKindId, ENVELOPE_KINDS } from '../lib/envelopes';
import { loadMyHome } from '../lib/locationApi';
import { Bolt } from './CurrentcyCard';
import SwapMatches from './SwapMatches';
import { BankTxn, listBankTxns, listBanks, txnsAsEntries, lineForTxn, isTransfer, isIncome, sortTxn, ignoreTxn, money, listMerchantRules, listRecentTxns, recurringBills, adoptBill, dismissBill, ruledOut, type MerchantRules, type BillSuggestion } from '../lib/bankApi';
import './BudgetTracker.css';

/** THE TRACKER (founder 2026-12-04: "what is your budget for each month? What
 *  do you need each month?… someone is gifting apples near you… it ticks that
 *  off… instead of paying for the apples… you have $3 to spend elsewhere").
 *
 *  Built from an audit of YNAB, Monarch, Copilot, Simplifi, Goodbudget and
 *  Rocket Money, translated to Lichen:
 *  - LEFT TO SPEND leads (Copilot/Simplifi's "safe to spend"), with a per-day
 *    pace for the rest of the month;
 *  - every monthly expense line is an ENVELOPE with a progress bar
 *    (Monarch/Goodbudget) — but the bar has THREE parts: spent, met by the
 *    network (green), and what's left;
 *  - MET BY THE NETWORK is the Lichen part: gifts, trades and loans count at
 *    what they'd have cost at the store, and that sum is money freed up;
 *  - COULD FILL YOUR PLAN: offerings near you that fit an envelope;
 *  - RECEIVED — COUNT IT?: a completed exchange you received asks once which
 *    envelope it filled (Rocket Money's "review new transactions").
 *  Private, planning only — nothing here moves money. */
export default function BudgetTracker({
  me, items, view, fromDate, toDate, periodName, isCurrent, onRemoveLine, onLinesChanged, onStarter, currentcyInCents, onAddIncome,
}: {
  me: string;
  items: BudgetItem[];
  view: 'month' | 'year';
  fromDate: string;            // YYYY-MM-DD inclusive
  toDate: string;              // YYYY-MM-DD exclusive
  periodName: string;
  isCurrent: boolean;
  onRemoveLine: (id: string) => void;
  /** A line was added from here (a noticed bill) — the card reloads its lines. */
  onLinesChanged?: () => void;
  onStarter: (label: string) => void;
  /** Current-cy that came in this period, from the real statement. */
  currentcyInCents: number | null;
  onAddIncome: () => void;
}) {
  const navigate = useNavigate();
  const [entries, setEntries] = useState<BudgetEntry[] | null>(null);
  const [standing, setStanding] = useState<Standing[]>([]);
  const [receipts, setReceipts] = useState<BudgetEntry[]>([]);
  const [txns, setTxns] = useState<BankTxn[]>([]);
  const [hiddenAccts, setHiddenAccts] = useState<Set<string>>(new Set());
  const [hasBank, setHasBank] = useState(false);
  const [rules, setRules] = useState<MerchantRules>(new Map());
  const [recent, setRecent] = useState<BankTxn[]>([]);
  const [watched, setWatched] = useState<Set<string>>(new Set());
  useEffect(() => { void myWatchedLines().then(setWatched); }, [me]);
  const [received, setReceived] = useState<Received[]>([]);
  const [offerings, setOfferings] = useState<FitPost[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [logging, setLogging] = useState(false);

  const envelopes = useMemo(
    () => items.filter((i) => i.bucket === 'expense' && i.cadence !== 'once' && !i.post_id),
    [items],
  );

  const reload = async () => {
    const groc = items.find((i) => i.bucket === 'expense' && i.cadence === 'monthly' && !i.post_id && /grocer/i.test(i.label ?? ''))?.id ?? null;
    const [e, st, rc] = await Promise.all([listEntries(me, fromDate, toDate), listStanding(me), receiptsAsEntries(me, fromDate, toDate, groc)]);
    setStanding(st); setReceipts(rc); setEntries(e);
    const banks = await listBanks(me);
    setHasBank(banks.length > 0);
    if (banks.length) {
      setHiddenAccts(new Set(banks.flatMap((b) => b.accounts.filter((a) => a.hidden).map((a) => a.id))));
      const [tx, rl, rc2] = await Promise.all([listBankTxns(me, fromDate, toDate), listMerchantRules(), isCurrent ? listRecentTxns(me) : Promise.resolve([] as BankTxn[])]);
      setRules(rl); setRecent(rc2); setTxns(tx);
    } else { setTxns([]); setRecent([]); }
  };
  useEffect(() => { void reload(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, [me, fromDate, toDate, items.length]);
  useEffect(() => {
    if (!isCurrent) { setReceived([]); return; }
    void listUncountedReceived(me).then(setReceived);
  }, [me, isCurrent]);
  useEffect(() => {
    let live = true;
    void loadMyHome().then((h) => listOpenOfferings(me, h.geo)).then((o) => { if (live) setOfferings(o); });
    return () => { live = false; };
  }, [me]);

  const planOf = (i: BudgetItem) => {
    const c = i.amount_cents ?? 0;
    if (view === 'month') return i.cadence === 'monthly' ? c : c / 12;
    return i.cadence === 'monthly' ? c * 12 : c;
  };
  const sumOf = (list: BudgetEntry[], kind: 'spent' | 'met') =>
    list.filter((e) => e.kind === kind).reduce((s, e) => s + e.cents, 0);

  // Logged entries plus every delivery of a standing gift that lands in the period.
  const all = useMemo(() => [
    ...(entries ?? []), ...receipts, ...txnsAsEntries(txns, envelopes, hiddenAccts, rules), ...standingAsEntries(standing, fromDate, toDate),
  ], [entries, receipts, txns, envelopes, hiddenAccts, rules, standing, fromDate, toDate]);
  const unsorted = useMemo(() => txns.filter((t) => !t.ignored && t.amount_cents > 0 && !isTransfer(t) && !hiddenAccts.has(t.account_id) && !ruledOut(t, rules) && !lineForTxn(t, envelopes, rules))
    .sort((a, b) => b.amount_cents - a.amount_cents), [txns, hiddenAccts, envelopes, rules]);
  const bills = useMemo(() => recurringBills(recent, envelopes, rules, hiddenAccts), [recent, envelopes, rules, hiddenAccts]);
  // THE KINDS PEOPLE LIVE BY (piece 6): envelopes grouped Housing → Giving, the rest after.
  const envGroups = useMemo(() => {
    const out: { id: string; name: string; items: BudgetItem[] }[] = [];
    for (const k of LIFE_ORDER) { const its = envelopes.filter((e) => lineKindId(e) === k.id); if (its.length) out.push({ ...k, items: its }); }
    const rest = envelopes.filter((e) => !LIFE_ORDER.some((k) => k.id === lineKindId(e)));
    if (rest.length) out.push({ id: 'other', name: 'Everything else', items: rest });
    return out;
  }, [envelopes]);
  const bankIn = useMemo(() => txns.filter((t) => !t.ignored && !hiddenAccts.has(t.account_id) && isIncome(t)).reduce((s, t) => s - t.amount_cents, 0), [txns, hiddenAccts]);
  const isStandingEntry = (x: BudgetEntry) => x.id.startsWith('standing:');
  const planned = envelopes.reduce((s, i) => s + planOf(i), 0);
  const spent = sumOf(all, 'spent');
  const met = sumOf(all, 'met');
  const left = planned - spent - met;

  // Copilot's pace: what's left, spread over the days that remain.
  const daysLeft = useMemo(() => {
    if (!isCurrent || view !== 'month') return 0;
    const now = new Date();
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return end - now.getDate() + 1;
  }, [isCurrent, view]);

  // Offerings that fit at least one envelope, each tagged with its first fit.
  const fits = useMemo(() => {
    const out: { post: FitPost; env: BudgetItem }[] = [];
    for (const p of offerings) {
      const env = bestEnvelope(envelopes, p);
      if (env) out.push({ post: p, env });
      if (out.length >= 6) break;
    }
    return out;
  }, [offerings, envelopes]);

  const pct = (part: number, whole: number) => whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0;

  if (entries === null) return null;

  if (!envelopes.length) {
    return (
      <div className="btrk btrk--empty">
        <p className="btrk__lead">
          <strong>Plan a month.</strong> Add what life asks of you each month — and
          when the network gifts, trades or lends you something that fits, it
          ticks off that line and frees the money you'd have spent.
        </p>
        <div className="btrk__starters">
          {LIFE_STARTERS.map((s) => (
            <button key={s} className="btrk__starter" onClick={() => onStarter(s)}>+ {s}</button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="btrk">
      {/* LEFT TO SPEND — the one number that matters. */}
      <div className="btrk__hero">
        <p className="btrk__eyebrow">{left >= 0 ? 'Left to spend' : 'Over plan'} · {periodName}</p>
        <p className={'btrk__big' + (left < 0 ? ' is-over' : '')}>{usd(Math.abs(left))}</p>
        <div className="btrk__bar btrk__bar--hero" aria-hidden>
          <span className="btrk__seg btrk__seg--spent" style={{ width: pct(spent, Math.max(planned, spent + met)) + '%' }} />
          <span className="btrk__seg btrk__seg--met" style={{ width: pct(met, Math.max(planned, spent + met)) + '%' }} />
        </div>
        <p className="btrk__legend">
          <span><i className="btrk__dot btrk__dot--spent" />Spent {usd(spent)}</span>
          <span><i className="btrk__dot btrk__dot--met" />Met by the network {usd(met)}</span>
          <span><i className="btrk__dot" />of {usd(planned)} planned</span>
        </p>
        {daysLeft > 0 && left > 0 && (
          <p className="btrk__pace">About {usd(left / daysLeft)} a day for the {daysLeft} days left.</p>
        )}
        {met > 0 && (
          <p className="btrk__freed">
            <Icon name="gift" size={15} />
            <span>
              The network covered <strong>{usd(met)}</strong> you&rsquo;d planned to spend
              {view === 'month' ? ' this month' : ' this year'} — money that&rsquo;s free for the rest of life.
            </span>
          </p>
        )}
        <button className="btrk__logbtn" onClick={() => setLogging((v) => !v)}>
          {logging ? 'Close' : '+ Log something'}
        </button>
        {logging && (
          <LogForm me={me} envelopes={envelopes} defaultItem={null}
            onDone={() => { setLogging(false); void reload(); }} />
        )}
      </div>

      {/* ALL TOGETHER — what you need, what the network covers, what's left to
          pay with money, and what money comes in for the work you render. */}
      <FlowStatement
        all={all} planned={planned} items={items} view={view} fromDate={fromDate} toDate={toDate}
        periodName={periodName} isCurrent={isCurrent} currentcyInCents={currentcyInCents} onAddIncome={onAddIncome}
        bankInCents={hasBank ? bankIn : null}
      />

      {/* FROM YOUR BANK — spending that didn't sort itself onto a line. */}
      {unsorted.length > 0 && (
        <UnsortedBank txns={unsorted} envelopes={envelopes} onDone={() => void reload()} />
      )}

      {/* BILLS WE NOTICED — recurring charges no line covers yet (never added silently). */}
      {bills.length > 0 && <NoticedBills me={me} bills={bills} onDone={() => { onLinesChanged?.(); void reload(); }} />}

      {/* RECEIVED — COUNT IT? (Rocket Money's review step, for the gift economy). */}
      {received.length > 0 && (
        <div className="btrk__received">
          <h3 className="btrk__h3">Received lately — count it toward your plan?</h3>
          {received.map((r) => (
            <CountReceived key={r.exchange_id} me={me} r={r} envelopes={envelopes}
              onDone={() => { setReceived((cur) => cur.filter((x) => x.exchange_id !== r.exchange_id)); void reload(); }} />
          ))}
        </div>
      )}

      {/* THE ENVELOPES */}
      <div className="btrk__envs">
        <h3 className="btrk__h3">Each month</h3>
        {envGroups.map((g) => (
          <div key={g.id} className="btrk__kind">
            {envGroups.length > 1 && (
              <p className="btrk__kindh">{g.name}<span> · {usd(g.items.reduce((s2, i) => s2 + planOf(i), 0))}</span></p>
            )}
        {g.items.map((e) => {
          const mine = all.filter((x) => x.budget_item_id === e.id);
          const keeps = standing.filter((x) => x.budget_item_id === e.id && (!x.ends_on || x.ends_on >= fromDate));
          const p = planOf(e), s = sumOf(mine, 'spent'), m = sumOf(mine, 'met');
          const l = p - s - m;
          const kindId = lineKindId(e);
          const kind = ENVELOPE_KINDS.find((k) => k.id === kindId) ?? envelopeKind(e.label);
          const isOpen = open === e.id;
          return (
            <div key={e.id} className={'btrk__env' + (isOpen ? ' is-open' : '')}>
              <button className="btrk__envhead" onClick={() => setOpen(isOpen ? null : e.id)} aria-expanded={isOpen}>
                <span className="btrk__envicon"><Icon name={kind?.icon ?? 'dollar'} size={16} /></span>
                <span className="btrk__envname">{e.label}</span>
                <span className={'btrk__envleft' + (l < 0 ? ' is-over' : '')}>
                  {l >= 0 ? `${usd(l)} left` : `${usd(-l)} over`}
                </span>
              </button>
              <div className="btrk__bar" aria-hidden>
                <span className="btrk__seg btrk__seg--spent" style={{ width: pct(s, Math.max(p, s + m)) + '%' }} />
                <span className="btrk__seg btrk__seg--met" style={{ width: pct(m, Math.max(p, s + m)) + '%' }} />
              </div>
              <p className="btrk__envsub">
                of {usd(p)}{e.cadence === 'yearly' && view === 'month' ? ' (a twelfth of the year)' : ''}
                {m > 0 && <> · <span className="btrk__metword">{usd(m)} met by the network</span></>}
                {s > 0 && <> · {usd(s)} spent</>}
              </p>
              {isOpen && (
                <div className="btrk__envbody">
                  {keeps.length > 0 && (
                    <ul className="btrk__entries btrk__keeps">
                      {keeps.map((x) => <StandingRow key={x.id} x={x} fromDate={fromDate} toDate={toDate} onChange={() => void reload()} />)}
                    </ul>
                  )}
                  {mine.some((x) => !isStandingEntry(x)) && (
                    <ul className="btrk__entries">
                      {mine.filter((x) => !isStandingEntry(x)).map((x) => <EntryRow key={x.id} x={x}
                        onRemove={x.id.startsWith('receipt:') || x.id.startsWith('bank:') ? undefined : async () => { await removeEntry(x.id); void reload(); }} />)}
                    </ul>
                  )}
                  <LogForm me={me} envelopes={envelopes} defaultItem={e.id} onDone={() => void reload()} />
                  <div className="btrk__watchrow">
                    {(() => {
                      const on = watched.has((e.label ?? '').toLowerCase());
                      return (
                        <button className={'btrk__watch' + (on ? ' is-on' : '')} aria-pressed={on}
                          onClick={async () => {
                            const now = await watchBudgetLine(e.id, !on);
                            setWatched((cur) => { const n = new Set(cur); const k = (e.label ?? '').toLowerCase(); if (now) n.add(k); else n.delete(k); return n; });
                          }}>
                          <Icon name="brain" size={14} />
                          {on ? 'Your AI Partner is watching for this ✓' : 'Have my AI Partner watch for this'}
                        </button>
                      );
                    })()}
                    <button className="btrk__link"
                      onClick={() => navigate('/assistant/feed?thread=currentcy&convo=new&ask=' + encodeURIComponent(
                        `Find me the most cost-effective way to cover my ${e.label} this month (about ${usd(l > 0 ? l : p)} left). Check Lichen first — gifts, trades and loans near me, and anything I could swap for — then my coupons, then stores near me on the open web with today's prices. Tell me the cheapest path and what you'd do next.`))}>
                      Find the cheapest way ›
                    </button>
                  </div>
                  <div className="btrk__envacts">
                    <button className="btrk__link"
                      onClick={() => navigate(`/compose?area=marketplace&title=${encodeURIComponent('ISO: ' + (e.label ?? ''))}&body=${encodeURIComponent('In search of ' + (e.label ?? '').toLowerCase() + ' — gifts, trades or loans welcome.')}`)}>
                      Ask the network for {e.label?.toLowerCase()} ›
                    </button>
                    <button className="btrk__link btrk__link--quiet" onClick={() => onRemoveLine(e.id)}>Remove this line</button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
          </div>
        ))}
        {(() => {
          const loose = all.filter((x) => !isStandingEntry(x) && (!x.budget_item_id || !envelopes.some((e) => e.id === x.budget_item_id)));
          if (!loose.length) return null;
          return (
            <div className="btrk__env">
              <div className="btrk__envhead btrk__envhead--static">
                <span className="btrk__envicon"><Icon name="more-horizontal" size={16} /></span>
                <span className="btrk__envname">Not on a line</span>
              </div>
              <ul className="btrk__entries">
                {loose.map((x) => <EntryRow key={x.id} x={x} onRemove={async () => { await removeEntry(x.id); void reload(); }} />)}
              </ul>
            </div>
          );
        })()}
      </div>

      {isCurrent && <SwapMatches me={me} lines={items} />}

      {/* COULD FILL YOUR PLAN — offerings near you that fit an envelope. */}
      {fits.length > 0 && (
        <div className="btrk__fits">
          <h3 className="btrk__h3">Could fill your plan</h3>
          <p className="btrk__fitlead">Gifts, trades and loans on Lichen that fit your lines{offerings.some((o) => o.miles != null) ? ', nearest first' : ''}. Ask for one on its page — once it&rsquo;s yours, count it here.</p>
          <div className="btrk__fitgrid">
            {fits.map(({ post, env }) => (
              <Link key={post.id} to={`/posts/${post.id}`} className="btrk__fit">
                {post.photo
                  ? <img className="btrk__fitimg" src={post.photo} alt="" loading="lazy" />
                  : <span className="btrk__fitimg btrk__fitimg--none"><Icon name={envelopeKind(env.label)?.icon ?? 'gift'} size={22} /></span>}
                <span className="btrk__fittitle">{post.title}</span>
                <span className="btrk__fitmeta">
                  {modeWord(post.modes)}{post.miles != null ? ` · ${post.miles < 1 ? 'under a mile' : Math.round(post.miles) + ' mi'}` : ''}
                </span>
                <span className="btrk__fitfor">fits {env.label}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const MANNERS: { id: MetManner; label: string }[] = [
  { id: 'gift', label: 'A gift' }, { id: 'trade', label: 'A trade' },
  { id: 'lend', label: 'A loan' }, { id: 'currentcy', label: 'Current-cy' },
];
const MANNER_WORD: Record<MetManner, string> = { gift: 'gift', trade: 'trade', lend: 'loan', currentcy: 'paid in Current-cy', other: 'the network' };

function EntryRow({ x, onRemove }: { x: BudgetEntry; onRemove?: () => void }) {
  return (
    <li className="btrk__entry">
      <span className={'btrk__entrykind' + (x.kind === 'met' ? ' is-met' : '')}>
        {x.kind === 'met' ? `Met · ${MANNER_WORD[x.manner ?? 'other']}` : 'Spent'}
      </span>
      <span className="btrk__entrylabel">
        {x.post_id ? <Link className="link-cue" to={`/posts/${x.post_id}`}>{x.label || 'from the network'}</Link> : (x.label || '—')}
        <em> · {new Date(x.on_date + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</em>
      </span>
      <span className="btrk__entryamt">{usd(x.cents)}</span>
      {onRemove
        ? <button className="btrk__x" aria-label="Remove" onClick={onRemove}>×</button>
        : x.id.startsWith('bank:')
          ? <BankMove id={x.id.slice(5)} />
          : <Link className="btrk__link btrk__link--quiet" to="/food?view=pantry" title="Snapped in Food — change it there">Food ›</Link>}
    </li>
  );
}

/** One form for both gestures: "I bought it" and "the network covered it". */
function LogForm({ me, envelopes, defaultItem, onDone }: {
  me: string; envelopes: BudgetItem[]; defaultItem: string | null; onDone: () => void;
}) {
  const [kind, setKind] = useState<'spent' | 'met'>('met');
  const [manner, setManner] = useState<MetManner>('gift');
  const [itemId, setItemId] = useState<string>(defaultItem ?? envelopes[0]?.id ?? '');
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [repeat, setRepeat] = useState(false);
  const [cadence, setCadence] = useState<StandingCadence>('weekly');
  const [until, setUntil] = useState('');
  const [from, setFrom] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    const n = Number(amount);
    if (!amount || !Number.isFinite(n) || n <= 0) {
      setErr(kind === 'met' ? 'What would it have cost at the store?' : 'How much did it cost?'); return;
    }
    if (kind === 'met' && repeat && !label.trim()) { setErr('What keeps coming? e.g. "Organic produce box"'); return; }
    if (kind === 'met' && repeat && until && until < date) { setErr('It can\u2019t end before it starts.'); return; }
    setBusy(true); setErr('');
    try {
      if (kind === 'met' && repeat) {
        await addStanding(me, {
          budget_item_id: itemId || null, label, from_name: from || null, manner,
          cents: n * 100, cadence, starts_on: date, ends_on: until || null,
        });
      } else {
        await addEntry(me, { budgetItemId: itemId || null, kind, manner, label, cents: n * 100, onDate: date });
      }
      setLabel(''); setAmount(''); setFrom(''); setUntil(''); setRepeat(false); onDone();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="btrk__log">
      <div className="btrk__seg2" role="tablist">
        <button className={kind === 'met' ? 'is-on' : ''} onClick={() => setKind('met')}>The network covered it</button>
        <button className={kind === 'spent' ? 'is-on' : ''} onClick={() => setKind('spent')}>I bought it</button>
      </div>
      {kind === 'met' && (
        <div className="btrk__chips">
          {MANNERS.map((m) => (
            <button key={m.id} className={'btrk__chip' + (manner === m.id ? ' is-on' : '')} onClick={() => setManner(m.id)}>{m.label}</button>
          ))}
        </div>
      )}
      <div className="btrk__logrow">
        <input className="btrk__in" placeholder={kind === 'met' ? 'What was it?' : 'What was it?'}
          value={label} maxLength={160} onChange={(e) => setLabel(e.target.value)} />
        <input className="btrk__in btrk__in--amt" inputMode="decimal"
          placeholder={kind === 'met' ? '$ at the store' : '$ spent'}
          value={amount} onChange={(e) => setAmount(numericAmount(e.target.value))} />
      </div>
      {kind === 'met' && (
        <label className="btrk__check">
          <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
          <span>It keeps coming — a weekly box, a monthly trade</span>
        </label>
      )}
      {kind === 'met' && repeat && (
        <div className="btrk__logrow">
          <select className="btrk__in btrk__sel" value={cadence} onChange={(e) => setCadence(e.target.value as StandingCadence)} aria-label="How often?">
            <option value="weekly">Every week</option>
            <option value="biweekly">Every two weeks</option>
            <option value="monthly">Every month</option>
          </select>
          <input className="btrk__in" placeholder="From whom? (optional)" value={from} maxLength={120} onChange={(e) => setFrom(e.target.value)} />
          <label className="btrk__until">Until
            <input className="btrk__in btrk__in--date" type="date" value={until} aria-label="Until (optional)" onChange={(e) => setUntil(e.target.value)} />
          </label>
        </div>
      )}
      <div className="btrk__logrow">
        {!defaultItem && envelopes.length > 0 && (
          <select className="btrk__in btrk__sel" value={itemId} onChange={(e) => setItemId(e.target.value)} aria-label="Which line?">
            {envelopes.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
            <option value="">Not on a line</option>
          </select>
        )}
        <input className="btrk__in btrk__in--date" type="date" value={date} aria-label={repeat ? 'First one' : 'When?'} onChange={(e) => setDate(e.target.value)} />
        <button className="btn btn-primary btrk__save" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Log it'}</button>
      </div>
      {kind === 'met' && <p className="btrk__hint">{repeat
        ? 'The amount is each time it comes, at what you\u2019d pay where you shop. Leave Until empty if it has no end yet.'
        : <>Use what you&rsquo;d usually pay where you shop — that&rsquo;s the money it frees.</>}</p>}
      {err && <p className="btrk__err">{err}</p>}
    </div>
  );
}

function CountReceived({ me, r, envelopes, onDone }: { me: string; r: Received; envelopes: BudgetItem[]; onDone: () => void }) {
  const guess = bestEnvelope(envelopes, { title: r.title })?.id ?? envelopes[0]?.id ?? '';
  const start = r.listed_cents ?? (r.amount != null ? Math.round(r.amount * 100) : null);
  const [itemId, setItemId] = useState(guess);
  const [amount, setAmount] = useState(start ? String(start / 100) : '');
  const [repeat, setRepeat] = useState(false);
  const [cadence, setCadence] = useState<StandingCadence>('weekly');
  const [until, setUntil] = useState('');
  const [err, setErr] = useState('');
  const manner = mannerOfMode(r.mode);
  const count = async (skip: boolean) => {
    const n = Number(amount);
    if (!skip && (!amount || !Number.isFinite(n) || n <= 0)) { setErr('What would it have cost at the store?'); return; }
    try {
      if (!skip && repeat) {
        // The standing gift counts this delivery and every one after; a skip
        // row with the exchange id stops this prompt from asking again.
        const day = r.completed_at.slice(0, 10);
        if (until && until < day) { setErr('It can\u2019t end before it started.'); return; }
        await addStanding(me, {
          budget_item_id: itemId || null, label: r.title, from_name: r.from_name, manner,
          cents: n * 100, cadence, starts_on: day, ends_on: until || null, post_id: r.post_id, exchange_id: r.exchange_id,
        });
        await addEntry(me, { budgetItemId: null, kind: 'skip', cents: 0, onDate: day, postId: r.post_id, exchangeId: r.exchange_id });
        onDone(); return;
      }
      await addEntry(me, {
        budgetItemId: skip ? null : (itemId || null), kind: skip ? 'skip' : 'met', manner,
        label: r.title + (r.from_name ? ` from ${r.from_name}` : ''), cents: skip ? 0 : n * 100,
        onDate: r.completed_at.slice(0, 10), postId: r.post_id, exchangeId: r.exchange_id,
      });
      onDone();
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="btrk__rec">
      <p className="btrk__rectitle">
        <Icon name={manner === 'gift' ? 'gift' : manner === 'trade' ? 'trade' : manner === 'lend' ? 'lend' : 'currentcy'} size={15} />
        <span><strong>{r.title}</strong>{r.from_name ? ` from ${r.from_name}` : ''} · {MANNER_WORD[manner]}</span>
      </p>
      <div className="btrk__logrow">
        <select className="btrk__in btrk__sel" value={itemId} onChange={(e) => setItemId(e.target.value)} aria-label="Which line did it fill?">
          {envelopes.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
          <option value="">Not on a line</option>
        </select>
        <input className="btrk__in btrk__in--amt" inputMode="decimal" placeholder="$ at the store"
          value={amount} onChange={(e) => setAmount(numericAmount(e.target.value))} />
        <button className="btn btn-primary btrk__save" onClick={() => void count(false)}>Count it</button>
        <button className="btrk__link btrk__link--quiet" onClick={() => void count(true)}>Not a budget thing</button>
      </div>
      <label className="btrk__check">
        <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
        <span>This keeps coming</span>
      </label>
      {repeat && (
        <div className="btrk__logrow">
          <select className="btrk__in btrk__sel" value={cadence} onChange={(e) => setCadence(e.target.value as StandingCadence)} aria-label="How often?">
            <option value="weekly">Every week</option>
            <option value="biweekly">Every two weeks</option>
            <option value="monthly">Every month</option>
          </select>
          <label className="btrk__until">Until
            <input className="btrk__in btrk__in--date" type="date" value={until} aria-label="Until (optional)" onChange={(e) => setUntil(e.target.value)} />
          </label>
        </div>
      )}
      {err && <p className="btrk__err">{err}</p>}
    </div>
  );
}

/** A gift or trade that keeps coming — how often, until when, how many land
 *  in this period, and the two ways to change it. */
function StandingRow({ x, fromDate, toDate, onChange }: { x: Standing; fromDate: string; toDate: string; onChange: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const n = standingDates(x, fromDate, toDate).length;
  const today = new Date().toISOString().slice(0, 10);
  const ended = !!x.ends_on && x.ends_on < today;
  const fmt = (d: string) => new Date(d + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return (
    <li className="btrk__entry btrk__keep">
      <span className="btrk__entrykind is-met"><Icon name="repeat" size={11} /> {MANNER_WORD[x.manner]}</span>
      <span className="btrk__entrylabel">
        {x.post_id ? <Link className="link-cue" to={`/posts/${x.post_id}`}>{x.label}</Link> : x.label}
        {x.from_name ? ` from ${x.from_name}` : ''}
        <em> · {usd(x.cents)} {cadenceWord(x.cadence)}{x.ends_on ? `${ended ? ', ended' : ' until'} ${fmt(x.ends_on)}` : ''}{n > 0 ? ` · ${n} this period` : ''}</em>
      </span>
      <span className="btrk__entryamt">{usd(x.cents * n)}</span>
      {!ended && !x.ends_on && (
        <button className="btrk__link btrk__link--quiet btrk__stop" onClick={async () => { await endStanding(x.id, today); onChange(); }}>It stopped</button>
      )}
      <button className="btrk__x" aria-label={confirm ? 'Remove it for good' : 'Remove'} title={confirm ? 'Tap again to remove it from every month' : 'Remove'}
        onClick={async () => { if (!confirm) { setConfirm(true); return; } await removeStanding(x.id); onChange(); }}>{confirm ? '✓' : '×'}</button>
    </li>
  );
}

/** ALL TOGETHER (founder 2026-12-05: "blend everything that's coming in via
 *  gift, everything that's coming in via exchange of your time and energy.
 *  And then the remainder is like what you need to pay for and what money's
 *  coming in for the goods and services that you're rendering"). */
function FlowStatement({ all, planned, items, view, fromDate, toDate, periodName, isCurrent, currentcyInCents, onAddIncome, bankInCents }: {
  all: BudgetEntry[]; planned: number; items: BudgetItem[]; view: 'month' | 'year';
  fromDate: string; toDate: string; periodName: string; isCurrent: boolean;
  currentcyInCents: number | null; onAddIncome: () => void; bankInCents: number | null;
}) {
  const scale = (i: BudgetItem) => {
    const c = i.amount_cents ?? 0;
    if (i.cadence === 'once') return i.on_date && i.on_date >= fromDate && i.on_date < toDate ? c : 0;
    if (view === 'month') return i.cadence === 'monthly' ? c : c / 12;
    return i.cadence === 'monthly' ? c * 12 : c;
  };
  const needs = items.filter((i) => i.bucket === 'need' && !i.post_id).reduce((s, i) => s + scale(i), 0);
  const incomeLines = items.filter((i) => i.bucket === 'income' && (i.amount_cents ?? 0) > 0);
  const plannedIncome = incomeLines.reduce((s, i) => s + scale(i), 0);
  const needed = planned + needs;
  const by = (m: MetManner[]) => all.filter((e) => e.kind === 'met' && m.includes(e.manner ?? 'other')).reduce((s, e) => s + e.cents, 0);
  const gifts = by(['gift', 'other']);
  const trades = by(['trade']);
  const loans = by(['lend']);
  const cc = by(['currentcy']);
  const covered = gifts + trades + loans + cc;
  const spent = all.filter((e) => e.kind === 'spent').reduce((s, e) => s + e.cents, 0);
  const toPay = Math.max(0, needed - covered - spent);
  const income = plannedIncome > 0 ? plannedIncome : (currentcyInCents ?? 0);
  const room = income - spent - toPay;
  if (needed <= 0) return null;
  const parts = [
    gifts > 0 && `gifts ${usd(gifts)}`, trades > 0 && `trades of time & goods ${usd(trades)}`,
    loans > 0 && `loans ${usd(loans)}`, cc > 0 && `Current-cy ${usd(cc)}`,
  ].filter(Boolean).join(' · ');
  return (
    <div className="btrk__flow">
      <h3 className="btrk__h3">{periodName}, all together</h3>
      <dl className="btrk__flowlist">
        <div><dt>What you need</dt><dd>{usd(needed)}</dd></div>
        {needs > 0 && <p className="btrk__flowsub">includes {usd(needs)} of needs you can&rsquo;t fund yet</p>}
        <div className="is-met"><dt>The network covers</dt><dd>−{usd(covered)}</dd></div>
        {parts && <p className="btrk__flowsub">{parts}</p>}
        {spent > 0 && <div><dt>Already paid with money</dt><dd>−{usd(spent)}</dd></div>}
        <div className="is-total"><dt>Still to pay with money</dt><dd>{usd(toPay)}</dd></div>
        <div className="is-in"><dt>{plannedIncome > 0 ? 'Money coming in for your work' : `Current-cy in${isCurrent ? ' so far' : ''}`}</dt><dd>{usd(income)}</dd></div>
        {plannedIncome > 0 && currentcyInCents != null && currentcyInCents > 0 && (
          <p className="btrk__flowsub"><Bolt small />{usd(currentcyInCents).slice(1)} Current-cy has arrived{isCurrent ? ' so far' : ''}, from your real statement</p>
        )}
        {bankInCents != null && bankInCents > 0 && (
          <p className="btrk__flowsub">{money(bankInCents)} has landed in your bank{isCurrent ? ' so far' : ''}</p>
        )}
        <div className={'is-total ' + (room >= 0 ? 'is-room' : 'is-short')}>
          <dt>{room >= 0 ? 'Room to spare' : 'Short by'}</dt><dd>{usd(Math.abs(room))}</dd>
        </div>
      </dl>
      {plannedIncome <= 0 && (
        <button className="btrk__link" onClick={onAddIncome}>+ Add what comes in each month for your work ›</button>
      )}
    </div>
  );
}

/** A bank transaction on a line: the × becomes "move" (back to the unsorted list). */
function BankMove({ id }: { id: string }) {
  const [gone, setGone] = useState(false);
  if (gone) return <span className="btrk__entrykind">left out</span>;
  return (
    <button className="btrk__link btrk__link--quiet" title="Leave this purchase out of your budget"
      onClick={async () => { await ignoreTxn(id, true); setGone(true); }}>Leave out</button>
  );
}

function NoticedBills({ me, bills, onDone }: { me: string; bills: BillSuggestion[]; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const kindName = (id: string | null) => LIFE_ORDER.find((k) => k.id === id)?.name;
  return (
    <div className="btrk__bank btrk__bills">
      <h3 className="btrk__h3">Bills we noticed</h3>
      <p className="btrk__fitlead">These charge you most months but aren&rsquo;t on your plan yet. Add one and its charges fill that line from now on.</p>
      <ul className="btrk__entries">
        {bills.map((b) => (
          <li key={b.key} className="btrk__entry btrk__bill">
            <span className="btrk__entrylabel">
              <strong>{b.name}</strong> about {usd(b.monthlyCents)}/mo — add it?
              <em> · seen in {b.months} months{kindName(b.kindId) ? ` · ${kindName(b.kindId)}` : ''}</em>
            </span>
            <span className="btrk__billacts">
              <button className="btrk__link btrk__link--quiet" disabled={busy === b.key}
                onClick={async () => { setBusy(b.key); await dismissBill(b.key); setBusy(null); onDone(); }}>Not a bill</button>
              <button className="btrk__starter" disabled={busy === b.key}
                onClick={async () => { setBusy(b.key); setErr(''); try { await adoptBill(me, b); onDone(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); } }}>+ Add it</button>
            </span>
          </li>
        ))}
      </ul>
      {err && <p className="btrk__err">{err}</p>}
    </div>
  );
}

function UnsortedBank({ txns, envelopes, onDone }: { txns: BankTxn[]; envelopes: BudgetItem[]; onDone: () => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? txns : txns.slice(0, 6);
  const total = txns.reduce((s, t) => s + t.amount_cents, 0);
  return (
    <div className="btrk__bank">
      <h3 className="btrk__h3">From your bank — which line?</h3>
      <p className="btrk__fitlead">{txns.length} purchase{txns.length === 1 ? '' : 's'} ({money(total)}) didn&rsquo;t sort themselves. File one once and every later charge from that place follows.</p>
      <ul className="btrk__entries">
        {shown.map((t) => (
          <li key={t.id} className="btrk__entry btrk__banktxn">
            <span className="btrk__entrylabel">{t.merchant || t.name}<em> · {new Date(t.on_date + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{t.pending ? ' · pending' : ''}</em></span>
            <span className="btrk__entryamt">{money(t.amount_cents)}</span>
            <select className="btrk__in btrk__sel btrk__banksel" value="" aria-label="Which line?"
              onChange={async (e) => {
                const v = e.target.value;
                if (v === '__no') await ignoreTxn(t.id, true, t); else if (v) await sortTxn(t.id, v, t);
                onDone();
              }}>
              <option value="">File on…</option>
              {envelopes.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
              <option value="__no">Not part of my budget</option>
            </select>
          </li>
        ))}
      </ul>
      {txns.length > 6 && <button className="btrk__link" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${txns.length}`}</button>}
    </div>
  );
}

function usd(cents: number): string {
  const v = Math.round(cents) / 100;
  return '$' + v.toLocaleString(undefined, { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
}
function modeWord(modes: string[]): string {
  if (modes.some((m) => ['gift', 'free', 'lichen'].includes(m))) return 'Gift';
  if (modes.includes('trade')) return 'Trade';
  if (modes.includes('lend')) return 'To borrow';
  return 'Offering';
}
