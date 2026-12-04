import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AreaFeed from './AreaFeed';
import { useAuth } from '../auth/AuthProvider';
import { loadMyShelf, SHELF_LABEL, type ShelfItem, type ShelfStatus } from '../lib/libraryShelfApi';
import { postMedium } from '../lib/feedMapping';
import { Icon, type IconName } from '../components/Icon';
import './Library.css';

const MEDIUM_ICON: Record<string, IconName> = { read: 'book', look: 'image', listen: 'mic', watch: 'video' };

function titleOf(it: ShelfItem) {
  return it.post.title?.trim() || (it.post.body ?? '').trim().slice(0, 70) || 'Untitled piece';
}
function byOf(it: ShelfItem) {
  const p = it.post as unknown as { author_space?: { name?: string } | null; author?: { full_name?: string | null } | null };
  return p.author_space?.name ?? p.author?.full_name ?? 'a member';
}

function ShelfRow({ it }: { it: ShelfItem }) {
  const navigate = useNavigate();
  const media = Array.isArray(it.post.details?.media) ? it.post.details.media as { type: string; url: string }[] : [];
  const photo = media.find((m) => m.type === 'photo')?.url ?? it.post.image_url ?? null;
  return (
    <button className="lib__row" onClick={() => navigate(`/posts/${it.post.id}`)}>
      {photo
        ? <img className="lib__thumb" src={photo} alt="" loading="lazy" />
        : <span className="lib__thumb lib__thumb--icon" aria-hidden><Icon name={MEDIUM_ICON[postMedium(it.post)] ?? 'book'} size={18} /></span>}
      <span className="lib__rowbody">
        <span className="lib__rowtitle">{titleOf(it)}</span>
        <span className="lib__rowmeta">{byOf(it)}</span>
      </span>
    </button>
  );
}

/** THE LIBRARY HOME (builder shift 2026-12-04, Library build b): the room's
 *  stream stays AreaFeed; a signed-in member gets a Library | My shelf word
 *  toggle under the tools, a "Pick up where you left off" band, and the
 *  whole private shelf at ?view=shelf. Scoped arrivals pass straight to
 *  AreaFeed untouched. */
export default function Library() {
  const { user } = useAuth();
  const me = user?.id ?? null;
  const [params] = useSearchParams();
  const shelfView = params.get('view') === 'shelf';
  const [shelf, setShelf] = useState<ShelfItem[] | null>(null);

  useEffect(() => {
    if (!me) { setShelf([]); return; }
    let alive = true;
    void loadMyShelf().then((s) => { if (alive) setShelf(s); }).catch(() => { if (alive) setShelf([]); });
    return () => { alive = false; };
  }, [me]);

  const groups = useMemo(() => {
    const g: Record<ShelfStatus, ShelfItem[]> = { reading: [], want: [], done: [] };
    for (const it of shelf ?? []) g[it.status].push(it);
    return g;
  }, [shelf]);

  const toggle = me ? (
    <div className="lib__views" role="tablist" aria-label="Library view">
      {shelfView
        ? <Link className="lib__viewtab" role="tab" aria-selected="false" to="/library">Library</Link>
        : <span className="lib__viewtab is-on" role="tab" aria-selected="true">Library</span>}
      {shelfView
        ? <span className="lib__viewtab is-on" role="tab" aria-selected="true">My shelf</span>
        : <Link className="lib__viewtab" role="tab" aria-selected="false" to="/library?view=shelf">My shelf</Link>}
    </div>
  ) : null;

  if (shelfView && me) {
    const empty = shelf !== null && shelf.length === 0;
    return (
      <div className="lib">
        <header className="myc__head">
          <h1 className="myc__title">My <em className="display-italic">shelf.</em></h1>
          <p className="myc__sub">What you want to read, watch or listen to, what you&rsquo;re in the middle of, and what you&rsquo;ve finished. Only you see it.</p>
        </header>
        {toggle}
        {shelf === null && <p className="lib__muted">Loading…</p>}
        {empty && (
          <p className="lib__muted">
            Nothing on your shelf yet. Open any piece in the Library and tap <strong>Want to</strong>, <strong>In progress</strong> or <strong>Finished</strong> under it.
          </p>
        )}
        {(['reading', 'want', 'done'] as ShelfStatus[]).map((s) => groups[s].length > 0 && (
          <section key={s} className="lib__section">
            <h2 className="lib__h2">{s === 'reading' ? 'In progress' : SHELF_LABEL[s]}</h2>
            <div className="lib__rows">{groups[s].map((it) => <ShelfRow key={it.post.id} it={it} />)}</div>
          </section>
        ))}
      </div>
    );
  }

  const pickUp = groups.reading.slice(0, 3);
  const band = me ? (
    <div className="lib__band">
      {toggle}
      {pickUp.length > 0 && (
        <section className="lib__section" aria-label="Pick up where you left off">
          <h2 className="lib__h2">Pick up where you left off</h2>
          <div className="lib__rows">{pickUp.map((it) => <ShelfRow key={it.post.id} it={it} />)}</div>
          {groups.reading.length > 3 && (
            <Link className="lib__more link-cue" to="/library?view=shelf">Your whole shelf ›</Link>
          )}
        </section>
      )}
    </div>
  ) : null;

  return (
    <AreaFeed area="library" icon="book" crumb="Library"
      title="Lichen" italic="Library."
      sub="Essays, field guides, and zines on land, food, and care."
      addLabel="Contribute" emptyHint="Be the first — tap Contribute and share a piece worth keeping."
      mediaLenses originLenses collections structuredKind="path" browse topSlot={band} />
  );
}
