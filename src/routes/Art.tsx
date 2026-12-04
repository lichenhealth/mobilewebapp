import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AreaFeed from './AreaFeed';
import { useAuth } from '../auth/AuthProvider';
import { loadFeed, postAreas, type FeedPost } from '../lib/postsApi';
import { postMedium } from '../lib/feedMapping';
import { FocusImg } from '../lib/photoFocus';
import { Icon, type IconName } from '../components/Icon';
import Avatar from '../components/Avatar';
import './Art.css';

const MEDIUM_ICON: Record<string, IconName> = { read: 'palette', look: 'image', listen: 'mic', watch: 'video' };

type Maker = {
  key: string;               // 'member:<id>' | 'space:<id>'
  name: string;
  avatar: string | null;
  path: string;              // their scoped Art room
  pieces: FeedPost[];        // newest first
};

/** Group art pieces by who MADE them — the voice a piece speaks in (a space
 *  when it posted as one, else the person). Newest piece leads each maker. */
export function groupMakers(posts: FeedPost[]): Maker[] {
  const by = new Map<string, Maker>();
  for (const p of posts) {
    if (!postAreas(p).includes('art') || p.linked_event_id) continue;
    if ((p.details as { demo?: boolean })?.demo) continue;
    const isSpace = !!p.author_space_id;
    const key = isSpace ? `space:${p.author_space_id}` : `member:${p.author_id}`;
    let m = by.get(key);
    if (!m) {
      m = {
        key,
        name: (isSpace ? p.author_space?.name : p.author?.full_name) || 'A member',
        avatar: (isSpace ? p.author_space?.avatar_url : p.author?.avatar_url) ?? null,
        path: isSpace ? `/art?space=${p.author_space_id}` : `/art?member=${p.author_id}`,
        pieces: [],
      };
      by.set(key, m);
    }
    m.pieces.push(p);
  }
  for (const m of by.values()) m.pieces.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return [...by.values()].sort((a, b) => b.pieces[0].created_at.localeCompare(a.pieces[0].created_at));
}

function Thumb({ p }: { p: FeedPost }) {
  const navigate = useNavigate();
  const media = Array.isArray(p.details?.media) ? p.details.media as { type: string; url: string; focus?: unknown }[] : [];
  const photo = media.find((m) => m.type === 'photo');
  const url = photo?.url ?? p.image_url ?? null;
  const label = p.title?.trim() || (p.body ?? '').trim().slice(0, 60) || 'A piece';
  return (
    <button className="art__thumb" onClick={() => navigate(`/posts/${p.id}`)} aria-label={label} title={label}>
      {url
        ? <FocusImg src={url} alt="" loading="lazy" focus={photo?.focus} allowContain={false} />
        : <span className="art__thumb-word">
            <Icon name={MEDIUM_ICON[postMedium(p)] ?? 'palette'} size={16} />
            <span>{label}</span>
          </span>}
    </button>
  );
}

/** THE ART HOME (builder shift 2026-12-04, Art build a — Behance's maker
 *  wall + Instagram's grid + Bandcamp's artist hub): the room's stream stays
 *  AreaFeed; a Gallery | Makers word toggle sits under the tools, and
 *  ?view=makers lists everyone who has shared art, each with a strip of their
 *  pieces opening that maker's own Art room. No counts — a maker shows up to
 *  four pieces and a door, never a tally. Scoped arrivals pass straight to
 *  AreaFeed untouched. */
export default function Art() {
  const { user } = useAuth();
  const me = user?.id ?? null;
  const [params] = useSearchParams();
  const makersView = params.get('view') === 'makers';
  const [posts, setPosts] = useState<FeedPost[] | null>(null);

  useEffect(() => {
    if (!makersView) return;
    let alive = true;
    void loadFeed(200).then((f) => { if (alive) setPosts(f); }).catch(() => { if (alive) setPosts([]); });
    return () => { alive = false; };
  }, [makersView]);

  const makers = useMemo(() => groupMakers(posts ?? []), [posts]);

  const toggle = (
    <div className="art__views" role="tablist" aria-label="Art view">
      {makersView
        ? <Link className="art__viewtab" role="tab" aria-selected="false" to="/art">Gallery</Link>
        : <span className="art__viewtab is-on" role="tab" aria-selected="true">Gallery</span>}
      {makersView
        ? <span className="art__viewtab is-on" role="tab" aria-selected="true">Makers</span>
        : <Link className="art__viewtab" role="tab" aria-selected="false" to="/art?view=makers">Makers</Link>}
    </div>
  );

  if (makersView) {
    return (
      <div className="art">
        <header className="myc__head">
          <h1 className="myc__title">The <em className="display-italic">makers.</em></h1>
          <p className="myc__sub">Everyone sharing what their hands made. Tap a name to walk through their work.</p>
        </header>
        {toggle}
        {posts === null && <p className="art__muted">Loading…</p>}
        {posts !== null && makers.length === 0 && (
          <p className="art__muted">No makers have shared art yet. {me ? 'Tap + in the Gallery to be the first.' : ''}</p>
        )}
        <div className="art__makers">
          {makers.map((m) => (
            <section key={m.key} className="art__maker">
              <Link className="art__maker-head" to={m.path}>
                <Avatar id={m.key} name={m.name} url={m.avatar} size={36} className={m.key.startsWith("space:") ? "avatar--logo" : ""} />
                <span className="art__maker-name">{m.name}</span>
                <span className="art__maker-go" aria-hidden>›</span>
              </Link>
              <div className="art__strip">
                {m.pieces.slice(0, 4).map((p) => <Thumb key={p.id} p={p} />)}
              </div>
            </section>
          ))}
        </div>
      </div>
    );
  }

  return (
    <AreaFeed area="art" icon="palette" crumb="Art"
      title="Lichen" italic="Art."
      sub="What members make — images, sound, words, and crafts."
      addLabel="Share art" emptyHint="Be the first — share something you made." mediaLenses
      topSlot={<div className="art__band">{toggle}</div>} />
  );
}
