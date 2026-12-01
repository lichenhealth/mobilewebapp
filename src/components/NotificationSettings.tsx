import { useEffect, useMemo, useState } from 'react';
import {
  loadNotificationSettings, setNotificationChannel, resetNotificationSettings,
  type NotifChannel, type NotifKindSetting,
} from '../lib/notificationPrefsApi';
import './NotificationSettings.css';

/** PER-KIND SWITCHES (founder 2026-12-01: "In app / Email / Phone switches for
 *  each kind of notification in Profile → Notifications"). Each kind is one row
 *  with three switches; a channel never touched follows the overall choice
 *  above it (`refreshKey` re-reads when that changes). The Brain's
 *  `notification_settings` tool writes the SAME rows (the shared-state rule). */

const CHANNELS: [NotifChannel, string][] = [['in_app', 'In app'], ['email', 'Email'], ['push', 'Phone']];

export default function NotificationSettings({ me, refreshKey, phoneOn }: {
  me: string; refreshKey?: string; phoneOn: boolean;
}) {
  const [rows, setRows] = useState<NotifKindSetting[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadNotificationSettings()
      .then((r) => { if (live) { setRows(r); setErr(''); } })
      .catch((e) => { if (live) setErr((e as Error).message || 'Couldn’t load your notification settings.'); });
    return () => { live = false; };
  }, [me, refreshKey]);

  const groups = useMemo(() => {
    const out: { grp: string; items: NotifKindSetting[] }[] = [];
    for (const r of rows ?? []) {
      const g = out.find((x) => x.grp === r.grp);
      if (g) g.items.push(r); else out.push({ grp: r.grp, items: [r] });
    }
    return out;
  }, [rows]);

  async function flip(r: NotifKindSetting, ch: NotifChannel) {
    const next = !r[ch];
    const key = `${r.kind}:${ch}`;
    setBusy(key); setErr('');
    setRows((cur) => cur?.map((x) => (x.kind === r.kind ? { ...x, [ch]: next, [`${ch}_set`]: true } : x)) ?? cur);
    try { await setNotificationChannel(me, [r.kind], ch, next); }
    catch (e) {
      setErr((e as Error).message || 'That didn’t save.');
      setRows((cur) => cur?.map((x) => (x.kind === r.kind ? r : x)) ?? cur);
    } finally { setBusy(null); }
  }

  async function reset() {
    setBusy('reset'); setErr('');
    try { await resetNotificationSettings(me); setRows(await loadNotificationSettings()); }
    catch (e) { setErr((e as Error).message || 'That didn’t save.'); }
    finally { setBusy(null); }
  }

  if (!rows) return err ? <p className="nset__msg">{err}</p> : <p className="nset__msg">Loading…</p>;
  const anySet = rows.some((r) => r.in_app_set || r.email_set || r.push_set);

  return (
    <div className="nset">
      <div className="nset__head">
        <p className="prof__push-title">By kind</p>
        <p className="prof__push-sub">Choose where each kind reaches you. Untouched ones follow your choice above.</p>
      </div>
      <div className="nset__cols" aria-hidden="true">
        <span />
        {CHANNELS.map(([k, label]) => <span key={k} className="nset__colname">{label}</span>)}
      </div>
      {groups.map((g) => (
        <section key={g.grp} className="nset__grp">
          <p className="nset__grpname">{g.grp}</p>
          {g.items.map((r) => (
            <div key={r.kind} className="nset__row">
              <div className="nset__what">
                <span className="nset__label">{r.label}</span>
                {r.hint && <span className="nset__hint">{r.hint}</span>}
              </div>
              {CHANNELS.map(([ch, label]) => (
                <button
                  key={ch} type="button"
                  className={'nset__sw' + (r[ch] ? ' is-on' : '')}
                  aria-pressed={r[ch]}
                  aria-label={`${label} for ${r.label}: ${r[ch] ? 'on' : 'off'}`}
                  data-tip={label}
                  disabled={busy === `${r.kind}:${ch}`}
                  onClick={() => void flip(r, ch)}
                >
                  {r[ch] ? '✓' : ''}
                </button>
              ))}
            </div>
          ))}
        </section>
      ))}
      {!phoneOn && rows.some((r) => r.push) && (
        <p className="nset__msg">Phone alerts arrive on devices where “On this device” is on.</p>
      )}
      {anySet && (
        <button type="button" className="nset__reset" disabled={busy === 'reset'} onClick={() => void reset()}>
          {busy === 'reset' ? 'Resetting…' : 'Reset every kind to my overall choice'}
        </button>
      )}
      {err && <p className="nset__msg">{err}</p>}
    </div>
  );
}
