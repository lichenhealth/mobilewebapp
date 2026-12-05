import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { Icon } from './Icon';
import { listGiftedStays, myIdentityTags, readStayGift, giftQualifies, giftAudience, nightsWord } from '../lib/giftStayApi';
import './TravelGifts.css';

/** FREE FOR YOU on /travel (founder 2026-12-05): stays whose hosts give
 *  unbooked nights to an identity the member carries. Shown only to members
 *  a gift is for — everyone else sees the ordinary listings. */
export default function TravelGifts() {
  const { user } = useAuth();
  const me = user?.id ?? null;
  const [rows, setRows] = useState<{ id: string; title: string; audience: string; lead: number; max: number }[]>([]);

  useEffect(() => {
    if (!me) return;
    let live = true;
    void Promise.all([listGiftedStays(), myIdentityTags(me)]).then(([posts, tags]) => {
      if (!live) return;
      setRows(posts.flatMap((p) => {
        const g = readStayGift(p.details);
        if (!g || p.author_id === me || !giftQualifies(g, tags)) return [];
        return [{ id: p.id, title: p.title?.trim() || p.body?.trim().slice(0, 60) || 'A stay', audience: giftAudience(g), lead: g.leadDays, max: g.maxNights }];
      }));
    });
    return () => { live = false; };
  }, [me]);

  if (rows.length === 0) return null;
  return (
    <section className="tgifts" aria-label="Free for you">
      <p className="tgifts__title"><Icon name="gift" size={16} /> Free for you</p>
      <p className="tgifts__sub">Hosts who give unbooked nights to people like you. Ask on the stay — the host says yes.</p>
      {rows.map((r) => (
        <Link key={r.id} to={`/posts/${r.id}#gifted`} className="tgifts__row">
          <span className="tgifts__name">{r.title}</span>
          <span className="tgifts__meta">for {r.audience} · nights open within {r.lead} days · up to {nightsWord(r.max)}</span>
        </Link>
      ))}
    </section>
  );
}
