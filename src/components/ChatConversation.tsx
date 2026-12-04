import { isHeic } from '../lib/heic';
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState, RefObject, ChangeEvent } from 'react';
import { Icon } from './Icon';
import { Bolt } from './CurrentcyCard';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import {
  MessageRow, MemberInfo, ChatKind, ReactionRow, Attachment, MediaType,
  KIND_LABEL, MESSAGE_COLS, REACTION_EMOJI,
  colorFor, monogramFor, formatTime, dayLabel, chatTitle, otherMember,
  uploadChatMedia, signChatMedia, loadReactions, toggleReaction,
  markChatRead, visitorIdOfKey, helpPartyOrder, CLAUDE_PROFILE_ID, LICHEN_HEALTH_PROFILE_ID, isRefAttachment, type PartySpace,
} from '../lib/chatApi';
import { EmojiPicker } from './EmojiPicker';
import { renderBold } from '../lib/inlineBold';
import { linkify, hrefFor } from '../lib/linkify';
import { loadPost, loadSpaceNames } from '../lib/postsApi';
import type { FeedPost } from '../lib/postsApi';
import Avatar from './Avatar';
import { postOpenPath } from '../lib/feedMapping';
import DocRefCard from './ChatDocCard';
import CalFeedCard from './CalFeedCard';
import UseRequestCard from './UseRequestCard';
import { useConfirm } from './ConfirmDialog';
import { createChatDoc, DOC_KIND_LABEL, type ChatDocKind } from '../lib/chatDocsApi';
import '../routes/ChatThread.css';

interface ChatInfo { id: string; kind: ChatKind; title: string | null; space_id: string | null; party?: PartySpace; helpMemberId?: string | null;
  /** The space whose OWN room this is — the header wears its logo (founder 2026-08-25). */
  roomSpace?: { id: string; name: string; avatarUrl: string | null } | null;
  /** care_team only: whose Concierge room this is — the room is named for
   *  the person, never "Care team" (founder 2026-09-13). */
  patientId?: string | null;
  /** Topic rooms (founder 2026-10-21): null = the space's main room. */
  topic?: string | null;
  /** Per-room AI consent: false = an AI-free room — nothing said here
   *  reaches any assistant, and the header/intro say so plainly. */
  assistantEnabled?: boolean; }
interface Pending { type: MediaType; path: string; localUrl: string; }

/** The full chat conversation (header + messages + composer) for one chat.
 *  Self-contained: loads its own data, subscribes to realtime, handles send /
 *  attachments / reactions / replies. Fills its parent (give the parent a bounded
 *  height). Used by the full-screen thread route and the Concierge care tab. */
export default function ChatConversation({
  chatId, me, onBack, onMenu, showIntro = true, hideHeader = false, onInfo, onRead, careAsk, onCareAskDone,
}: {
  chatId: string;
  me: string;
  onBack?: () => void;      // when set, the header shows a back button
  /** Phone full-screen thread only: the ☰ beside Back (founder 2026-10-21 —
   *  the fixed thread screen hid the TopBar and with it the menu). */
  onMenu?: () => void;
  showIntro?: boolean;
  /** Concierge's own board (founder 2026-12-02): the room IS the care team,
   *  so its name/members/settings header is redundant there. */
  hideHeader?: boolean;
  /** Gives the header's info circle a job (e.g. Concierge → Care Team tab). Hidden when absent. */
  onInfo?: () => void;
  /** Fired every time this pane marks the chat read — the split-view inbox
   *  zeroes its unread pill from this (founder 2026-08-24: the "2" that
   *  wouldn't go away while sitting inside the very chat it counted). */
  onRead?: (chatId: string) => void;
  /** "Ask about this entry" (founder 2026-09-14): a WOW/KOC card's chat door
   *  carries the entry here — it pins above the composer like the post
   *  about-card, the first message names the entry and TAGS its author
   *  (chat_messages.mentions), and in a care room only tagged caregivers are
   *  belled. The tag is structural — the entry's author — never typed. */
  careAsk?: { entryId: string; snippet: string; authorId: string; authorName: string } | null;
  onCareAskDone?: () => void;
}) {
  const [chat, setChat] = useState<ChatInfo | null>(null);
  const [members, setMembers] = useState<Record<string, MemberInfo>>({});
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const navigate = useNavigate();
  const [reactions, setReactions] = useState<ReactionRow[]>([]);
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState('');
  // "Chat about this post" (founder 2026-08-17): the card's chat door carries
  // the post here (?about=<id>) and it sits PINNED above the composer as a
  // card — title, who posted it, and when it was posted as a space, WHICH
  // human you're actually writing to (chat is person-to-person; a space
  // can't be in a chat, so the door goes to the person who posted). The
  // member can × it and just talk. While it's there, the first message
  // carries a line naming the post, so the other side has the context too.
  const [params] = useSearchParams();
  const aboutId = params.get('about');
  const [about, setAbout] = useState<{
    id: string; label: string; title: string; path: string; spaceName: string | null;
    body: string; photo: string | null;
  } | null>(null);
  const aboutDone = useRef(false);
  useEffect(() => {
    if (!aboutId || aboutDone.current) return;
    aboutDone.current = true;
    void loadPost(aboutId).then(async (p) => {
      if (!p) return;
      let spaceName: string | null = null;
      if (p.author_space_id) {
        const names = await loadSpaceNames([p.author_space_id]);
        spaceName = names.get(p.author_space_id) ?? null;
      }
      // THE FULL POST RIDES THE PIN (founder 2026-10-26: "the full post that
      // we're chatting about should be loaded, with the capacity to add text
      // below it in the share, just as you would a picture on your phone") —
      // photo + words, the iMessage photo-with-caption compose, with the
      // composer right beneath it.
      const media = (p.details as { media?: { type?: string; url?: string }[] } | null)?.media;
      const photo = media?.find((m) => m.type === 'photo' && m.url)?.url ?? p.image_url ?? null;
      setAbout({
        id: p.id,
        label: p.title || p.body.slice(0, 60) || 'this post',
        title: p.title || '',
        body: p.body || '',
        path: postOpenPath(p),
        spaceName,
        photo,
      });
    });
  }, [aboutId]);
  // ?draft= — same idea with the words supplied whole (the availability nudge
  // arrives this way): the member still presses send themselves, so whatever
  // lands in the thread is theirs, editable and declinable.
  const draftParam = params.get('draft');
  const draftDone = useRef(false);
  useEffect(() => {
    if (!draftParam || draftDone.current) return;
    draftDone.current = true;
    setDraft(draftParam);
  }, [draftParam]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [uploading, setUploading] = useState(false);
  // DOCS, POLLS & SPREADSHEETS FROM THE COMPOSER (founder 2026-10-21): the
  // paperclip menu offers the three in a space's rooms; creating one files it
  // in THIS room's drive and sends a card into the conversation.
  const [docPanel, setDocPanel] = useState<ChatDocKind | null>(null);
  const [docTitle, setDocTitle] = useState('');
  const [docOptions, setDocOptions] = useState<string[]>(['', '']);
  const [docAiFree, setDocAiFree] = useState(false);
  const [docBusy, setDocBusy] = useState(false);
  const [docMsg, setDocMsg] = useState('');
  const [replyTo, setReplyTo] = useState<MessageRow | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  // THE MESSAGE MENU (founder 2026-10-21): the full emoji picker opens
  // inside the menu for one message; hides are "delete for me"; a space
  // admin may delete for the whole group (server-checked RPC).
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [amSpaceAdmin, setAmSpaceAdmin] = useState(false);
  const confirmDialog = useConfirm();
  const scrollRef = useRef<HTMLDivElement>(null);
  const targetParam = params.get('m');
  const [anchor, setAnchor] = useState<{ id: string | null; unread: boolean }>({ id: null, unread: false });
  const positioned = useRef(false);
  const userMoved = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Initial load: chat, members, messages, reactions
  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const [cRes, mRes, msgRes] = await Promise.all([
        supabase.from('chats').select('id, kind, title, space_id, patient_id, direct_key, topic, assistant_enabled, party:spaces!chats_party_space_id_fkey(id, name, avatar_url), room_space:spaces!chats_space_id_fkey(id, name, avatar_url)').eq('id', chatId).maybeSingle(),
        supabase.from('chat_members').select('profile_id, last_read_at, profiles(full_name, avatar_url)').eq('chat_id', chatId),
        supabase.from('chat_messages').select(MESSAGE_COLS).eq('chat_id', chatId).order('created_at', { ascending: true }),
      ]);
      if (!active) return;
      if (!cRes.data) { setMissing(true); setLoading(false); return; }
      const c = cRes.data as unknown as { id: string; kind: ChatKind; title: string | null; space_id: string | null; patient_id: string | null; direct_key: string | null;
        topic: string | null; assistant_enabled: boolean;
        party: { id: string; name: string; avatar_url: string | null } | null;
        room_space: { id: string; name: string; avatar_url: string | null } | null };
      setChat({
        id: c.id, kind: c.kind, title: c.title, space_id: c.space_id,
        patientId: c.patient_id,
        topic: c.topic,
        assistantEnabled: c.assistant_enabled,
        roomSpace: c.room_space ? { id: c.room_space.id, name: c.room_space.name, avatarUrl: c.room_space.avatar_url } : null,
        party: c.party ? { id: c.party.id, name: c.party.name, avatarUrl: c.party.avatar_url, visitorId: visitorIdOfKey(c.direct_key) } : undefined,
        // A help room is keyed 'help:<member>' — the person being helped.
        helpMemberId: c.kind === 'help' && c.direct_key?.startsWith('help:') ? c.direct_key.slice(5) : null,
      });
      const map: Record<string, MemberInfo> = {};
      for (const r of (mRes.data as { profile_id: string; profiles: { full_name: string | null; avatar_url: string | null } | null }[] | null) ?? []) {
        map[r.profile_id] = {
          profile_id: r.profile_id,
          name: r.profiles?.full_name ?? 'Member',
          avatarUrl: r.profiles?.avatar_url ?? null,
        };
      }
      setMembers(map);
      const loaded = ((msgRes.data as MessageRow[] | null) ?? []);
      // WHERE TO OPEN (founder 2026-11-17: "when it clicks thru to his chat,
      // it goes to the top, so it should scroll to the unread message that the
      // notification is indicating"): a ?m=<message> from a bell wins, else
      // the first message from someone else after MY read cursor (read BEFORE
      // markChatRead bumps it below), else the newest words.
      const mine = ((mRes.data as { profile_id: string; last_read_at: string | null }[] | null) ?? []).find((r) => r.profile_id === me);
      const readAt = mine?.last_read_at ? new Date(mine.last_read_at).getTime() : null;
      const fromLink = targetParam && loaded.some((m) => m.id === targetParam) ? targetParam : null;
      const firstUnread = readAt == null ? null
        : loaded.find((m) => m.sender_id !== me && new Date(m.created_at).getTime() > readAt)?.id ?? null;
      setAnchor({ id: fromLink ?? firstUnread, unread: !fromLink && !!firstUnread });
      positioned.current = false; userMoved.current = false;
      setMessages(loaded);
      // "Delete for me" is a personal curtain — load this room's hides.
      const { data: hid } = await supabase.from('hidden_messages')
        .select('message_id').eq('chat_id', chatId);
      if (!active) return;
      setHidden(new Set(((hid as { message_id: string }[] | null) ?? []).map((h) => h.message_id)));
      // A space's own rooms carry steward moderation (delete for the group).
      if (c.space_id && ['organization', 'community', 'group', 'place'].includes(c.kind)) {
        const { data: sm } = await supabase.from('space_members')
          .select('role').eq('space_id', c.space_id).eq('profile_id', me).maybeSingle();
        if (!active) return;
        const role = (sm as { role?: string } | null)?.role;
        setAmSpaceAdmin(role === 'admin' || role === 'super_admin');
      } else {
        setAmSpaceAdmin(false);
      }
      setReactions(await loadReactions(chatId));
      setLoading(false);
      // Being here IS reading: bump the read cursor + clear this chat's
      // bell notifications (the TopBar updates itself via realtime).
      void markChatRead(chatId);
      onRead?.(chatId);
    })();
    return () => { active = false; };
    // `me` rides the admin-standing read — a cold boot can mount before auth
    // hydrates, and an effect keyed on chatId alone would decide "not an
    // admin" forever (the acting-as ready-gate lesson, in miniature).
  }, [chatId, me]);

  // Realtime: new messages
  useEffect(() => {
    if (!chatId) return;
    const channel = supabase
      .channel(`chat:${chatId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `chat_id=eq.${chatId}` },
        (payload) => {
          const row = payload.new as MessageRow;
          setMessages((cur) => (cur.some((m) => m.id === row.id) ? cur : [...cur, row]));
          void markChatRead(chatId);   // still looking — stay caught up
          onRead?.(chatId);
        },
      )
      // A deleted message leaves everyone's screen (founder 2026-10-21).
      // ⚠ No chat_id filter: DELETE payloads carry only the primary key
      // unless the table has REPLICA IDENTITY FULL — match by id instead.
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'chat_messages' },
        (payload) => {
          const gone = (payload.old as { id?: string } | null)?.id;
          if (gone) setMessages((cur) => cur.filter((m) => m.id !== gone));
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [chatId]);

  // Realtime: reactions (INSERT + DELETE; needs REPLICA IDENTITY FULL for delete filter)
  useEffect(() => {
    if (!chatId) return;
    const channel = supabase
      .channel(`reactions:${chatId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_message_reactions', filter: `chat_id=eq.${chatId}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const r = payload.new as ReactionRow;
            setReactions((cur) => (
              cur.some((x) => x.message_id === r.message_id && x.profile_id === r.profile_id && x.emoji === r.emoji)
                ? cur : [...cur, r]
            ));
          } else if (payload.eventType === 'DELETE') {
            const o = payload.old as ReactionRow;
            setReactions((cur) => cur.filter(
              (x) => !(x.message_id === o.message_id && x.profile_id === o.profile_id && x.emoji === o.emoji),
            ));
          }
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [chatId]);

  // Sign any attachment paths we haven't signed yet
  useEffect(() => {
    const need = new Set<string>();
    for (const m of messages) for (const a of m.attachments ?? []) {
      // A docref carries a chat_docs id and a postref a post id, not a
      // storage path — never sign those.
      if (!isRefAttachment(a) && !mediaUrls[a.url]) need.add(a.url);
    }
    if (need.size === 0) return;
    let active = true;
    signChatMedia([...need]).then((map) => { if (active) setMediaUrls((cur) => ({ ...cur, ...map })); });
    return () => { active = false; };
  }, [messages, mediaUrls]);

  // OPEN WHERE THE NEWS IS, THEN FOLLOW ONLY WHEN WATCHING. The first
  // placement lands on the anchor (a bell's message, or the first unread) or
  // the foot, and re-applies while photos/cards load and push the height —
  // until the reader scrolls themselves. After that a new message follows
  // only when the reader is already near the foot or it's their own.
  const placeNow = () => {
    const el = scrollRef.current;
    if (!el) return;
    const bubble = anchor.id ? el.querySelector<HTMLElement>(`[data-msg-id="${anchor.id}"]`) : null;
    const t = (anchor.unread && el.querySelector<HTMLElement>('.thread__new')) || bubble;
    if (t) {
      const lead = 8;
      el.scrollTop = Math.max(0, t.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - lead);
    } else el.scrollTop = el.scrollHeight;
  };
  useLayoutEffect(() => {
    if (loading || positioned.current || !scrollRef.current) return;
    positioned.current = true;
    placeNow();
    const el = scrollRef.current;
    const stop = () => { userMoved.current = true; };
    el.addEventListener('wheel', stop, { passive: true });
    el.addEventListener('touchstart', stop, { passive: true });
    el.addEventListener('keydown', stop);
    const ro = new ResizeObserver(() => { if (!userMoved.current) placeNow(); });
    Array.from(el.children).forEach((c) => ro.observe(c));
    const done = window.setTimeout(() => ro.disconnect(), 4000);
    return () => { ro.disconnect(); window.clearTimeout(done); el.removeEventListener('wheel', stop); el.removeEventListener('touchstart', stop); el.removeEventListener('keydown', stop); };
  }, [loading, anchor]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastCount = useRef(0);
  useEffect(() => {
    const el = scrollRef.current;
    const prev = lastCount.current;
    lastCount.current = messages.length;
    if (!el || !positioned.current || messages.length <= prev || prev === 0) return;
    const newest = messages[messages.length - 1];
    const nearFoot = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (nearFoot || newest?.sender_id === me) requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
  }, [messages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // THREAD FILTERS (founder 2026-11-15: "just like they are in a text thread
  // on iphone where you can go to pictures, links, etc"): one conversation,
  // narrowed — photos, links, docs, or by who wrote it (you, your Brain, them).
  const [filterOpen, setFilterOpen] = useState(false);
  const [filter, setFilter] = useState<ThreadFilter>('all');
  const visibleMsgs = useMemo(() => messages.filter((m) => !hidden.has(m.id)), [messages, hidden]);
  const hasBrain = useMemo(() => visibleMsgs.some((m) => m.via_brain), [visibleMsgs]);
  // AI ON OR OFF IN THE LOG (founder 2026-11-15: "a filter for filtering out
  // Ai messages, versus including them in a thread log") — independent of the
  // chips above: a Brain's words and Claude's own, shown or set aside.
  const isAi = (m: MessageRow) => !!m.via_brain || m.sender_id === CLAUDE_PROFILE_ID;
  const hasAi = useMemo(() => visibleMsgs.some(isAi), [visibleMsgs]); // eslint-disable-line react-hooks/exhaustive-deps
  const [hideAi, setHideAi] = useState(false);
  const runs = useMemo(() => groupRuns(visibleMsgs.filter((m) => (!hideAi || !isAi(m)) && matchesFilter(m, filter, me))), [visibleMsgs, filter, me, hideAi]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── The message menu's hands (founder 2026-10-21) ──────────────────────
  const copyMessage = (m: MessageRow) => {
    void navigator.clipboard?.writeText(m.body ?? '').catch(() => {});
  };
  const shareMessage = (m: MessageRow) => {
    const text = m.body ?? '';
    if (navigator.share) void navigator.share({ text }).catch(() => {});
    else copyMessage(m);
  };
  const saveMessage = async (m: MessageRow) => {
    const { error } = await supabase.from('saved_items')
      .insert({ profile_id: me, target_type: 'message', target_id: m.id });
    if (error && error.code !== '23505') alert(error.message);
  };
  const deleteMine = async (m: MessageRow) => {
    if (!(await confirmDialog({ message: 'Delete this message for everyone?', confirmLabel: 'Delete', danger: true }))) return false;
    setMessages((cur) => cur.filter((x) => x.id !== m.id));
    const { error } = await supabase.from('chat_messages').delete().eq('id', m.id);
    if (error) alert(error.message);
    return true;
  };
  const hideForMe = async (m: MessageRow) => {
    setHidden((cur) => new Set(cur).add(m.id));
    const { error } = await supabase.from('hidden_messages')
      .insert({ profile_id: me, message_id: m.id, chat_id: chatId });
    if (error && error.code !== '23505') alert(error.message);
  };
  const deleteForGroup = async (m: MessageRow) => {
    if (!(await confirmDialog({ message: 'Delete this message for the whole group?', confirmLabel: 'Delete for the group', danger: true }))) return false;
    setMessages((cur) => cur.filter((x) => x.id !== m.id));
    const { error } = await supabase.rpc('moderate_delete_chat_message', { p_message: m.id });
    if (error) alert(error.message);
    return true;
  };
  const canModerate = amSpaceAdmin && !!chat?.space_id
    && ['organization', 'community', 'group', 'place'].includes(chat?.kind ?? '');
  const messagesById = useMemo(() => {
    const m: Record<string, MessageRow> = {};
    for (const msg of messages) m[msg.id] = msg;
    return m;
  }, [messages]);
  const reactionsByMessage = useMemo(() => {
    const m: Record<string, ReactionRow[]> = {};
    for (const r of reactions) (m[r.message_id] ??= []).push(r);
    return m;
  }, [reactions]);

  async function addPending(file: Blob, ext: string, type: MediaType) {
    if (!chat) return;
    setUploading(true);
    try {
      const path = await uploadChatMedia(chat.id, file, ext);
      setPending((p) => [...p, { type, path, localUrl: URL.createObjectURL(file) }]);
    } catch (e) {
      console.error('Upload failed', e);
    }
    setUploading(false);
  }

  const sendMessage = async () => {
    const text = draft.trim();
    const ask = careAsk ?? null;
    if ((!text && pending.length === 0 && !about && !ask) || !me || !chat || uploading) return;
    // The pinned post rides the message as a POSTREF attachment, so BOTH
    // sides see the whole card in the thread (founder 2026-10-26: "have the
    // receiver see the whole card") — the body is just the member's words,
    // the iMessage photo-with-caption shape. A care ask keeps its worded line
    // (it names + bells the entry's author, not a post).
    const uploaded: Attachment[] = pending.map((p) => ({ type: p.type, url: p.path }));
    const withPost: Attachment[] = about
      ? [{ type: 'postref', url: about.id }, ...uploaded]
      : uploaded;
    const attachments: Attachment[] | null = withPost.length ? withPost : null;
    const reply = replyTo?.id ?? null;
    const bodyText = ask
      ? `@${ask.authorName} · about "${ask.snippet}"${text ? `\n\n${text}` : ''}`
      : (text || null);
    setDraft(''); setPending([]); setReplyTo(null); setAbout(null);
    if (ask) onCareAskDone?.();
    const { data, error } = await supabase
      .from('chat_messages')
      .insert({
        chat_id: chat.id, sender_id: me, body: bodyText, attachments, reply_to: reply,
        // The bell rule reads this server-side: in a care room, caregivers
        // are belled only when named (the patient always hears their room).
        ...(ask ? { mentions: [ask.authorId] } : {}),
      })
      .select(MESSAGE_COLS)
      .single();
    if (!error && data) {
      const row = data as MessageRow;
      setMessages((cur) => (cur.some((m) => m.id === row.id) ? cur : [...cur, row]));
    }
  };

  // Create a doc/poll/spreadsheet in THIS room's drive + send its card into
  // the conversation (founder 2026-10-21). Docs and sheets open their editor
  // right away; a poll is complete the moment it lands.
  const createDoc = async () => {
    if (!chat || !me || !docPanel) return;
    const title = docTitle.trim();
    if (!title) return;
    const opts = docPanel === 'poll' ? docOptions.map((o) => o.trim()).filter(Boolean) : undefined;
    if (docPanel === 'poll' && (opts?.length ?? 0) < 2) { setDocMsg('Give the poll at least two options.'); return; }
    setDocBusy(true); setDocMsg('');
    try {
      const doc = await createChatDoc(me, chat.id, docPanel, title, { ai: !docAiFree, options: opts });
      const { data } = await supabase
        .from('chat_messages')
        .insert({ chat_id: chat.id, sender_id: me, body: null, attachments: [{ type: 'docref', url: doc.id, kind: doc.kind }] })
        .select(MESSAGE_COLS)
        .single();
      if (data) {
        const row = data as MessageRow;
        setMessages((cur) => (cur.some((m) => m.id === row.id) ? cur : [...cur, row]));
      }
      const kind = docPanel;
      setDocPanel(null); setDocTitle(''); setDocOptions(['', '']); setDocAiFree(false);
      if (kind !== 'poll') navigate(`/docs/${doc.id}`);
    } catch (e) { setDocMsg(e instanceof Error ? e.message : 'That didn’t work.'); }
    setDocBusy(false);
  };

  const react = async (messageId: string, emoji: string) => {
    if (!chat || !me) return;
    const mine = (reactionsByMessage[messageId] ?? []).some((r) => r.profile_id === me && r.emoji === emoji);
    setMenuFor(null);
    setReactions((cur) => mine
      ? cur.filter((r) => !(r.message_id === messageId && r.profile_id === me && r.emoji === emoji))
      : [...cur, { message_id: messageId, chat_id: chat.id, profile_id: me, emoji }]);
    try {
      await toggleReaction(chat.id, messageId, emoji, me, !mine);
    } catch (e) { console.error(e); }
  };

  if (missing) {
    return (
      <div className="conv conv--missing">
        {onBack && (
          <button className="thread__back" onClick={onBack}>
            <Icon name="arrow-left" size={18} /> Back
          </button>
        )}
        <p>That conversation doesn't exist, or you're not a member.</p>
      </div>
    );
  }
  if (loading || !chat) {
    return <div className="conv"><p style={{ padding: 24, color: 'var(--ink-faint)' }}>Loading…</p></div>;
  }

  const memberList = Object.values(members);
  // A topic room reads "«Space» · «topic»" — whose room, then which thread.
  const title = chat.topic && chat.roomSpace
    ? `${chat.roomSpace.name} · ${chat.topic}`
    : chatTitle(chat.kind, chat.title, memberList, me, chat.party, chat.helpMemberId, chat.patientId);
  // Docs/polls/spreadsheets live in a SPACE room's drive — the composer
  // offers them there (founder 2026-10-21); DMs and the rest stay plain chat.
  const docable = ['organization', 'community', 'group', 'place'].includes(chat.kind);

  return (
    <div className="conv">
      {!hideHeader && <ChatHeader
        chat={chat} title={title} members={memberList} me={me} onBack={onBack} onMenu={onMenu} onInfo={onInfo}
        onDrive={docable ? () => navigate(`/chat/${chat.id}/drive`) : undefined}
        onFilter={() => { setFilterOpen((o) => { if (o) { setFilter('all'); setHideAi(false); } return !o; }); }} filterOn={filterOpen || filter !== 'all' || hideAi}
      />}
      {filterOpen && (
        <div className="thread__filters" role="group" aria-label="Show">
          {threadFilterOptions(chat.kind === 'direct', hasBrain, memberList.find((x) => x.profile_id !== me)?.name ?? '').map(([k, label]) => (
            <button key={k} type="button" className={'thread__filter' + (filter === k ? ' is-on' : '')} onClick={() => setFilter(k)}>{label}</button>
          ))}
          {hasAi && (
            <label className="thread__aitoggle">
              <input type="checkbox" checked={!hideAi} onChange={(e) => setHideAi(!e.target.checked)} />
              Include AI messages
            </label>
          )}
        </div>
      )}
      <div className="thread__scroll" ref={scrollRef}>
        {showIntro && <ChatIntro chat={chat} title={title} members={memberList} me={me} />}
        {(filter !== 'all' || hideAi) && runs.length === 0 && (
          <p className="thread__day">Nothing like that in this conversation yet.</p>
        )}
        {runs.map((run, i) => {
          const day = new Date(run.messages[0].created_at).toDateString();
          const prevDay = i > 0 ? new Date(runs[i - 1].messages[0].created_at).toDateString() : null;
          return (
            <Fragment key={i}>
              {day !== prevDay && (
                <div className="thread__day">{dayLabel(run.messages[0].created_at)}</div>
              )}
              {anchor.unread && run.messages[0].id === anchor.id && (
                <div className="thread__new" role="separator"><span>New</span></div>
              )}
              <MessageRun
                targetId={anchor.id}
                run={run}
                me={me}
                helpMemberId={chat.helpMemberId}
                members={members}
                messagesById={messagesById}
                reactionsByMessage={reactionsByMessage}
                mediaUrls={mediaUrls}
                menuFor={menuFor}
                setMenuFor={setMenuFor}
                onReply={setReplyTo}
                onReact={react}
                pickerFor={pickerFor}
                setPickerFor={setPickerFor}
                onCopy={copyMessage}
                onShare={shareMessage}
                onSave={(m) => void saveMessage(m)}
                onDeleteMine={(m) => void deleteMine(m).then((ok) => { if (ok) setMenuFor(null); })}
                onHideForMe={(m) => { void hideForMe(m); setMenuFor(null); }}
                onDeleteForGroup={(m) => void deleteForGroup(m).then((ok) => { if (ok) setMenuFor(null); })}
                canModerate={canModerate}
              />
            </Fragment>
          );
        })}
      </div>
      {about && (
        /* THE FULL POST IN THE COMPOSE (founder 2026-10-26: "think of the
           full post with the capacity to text details about it, below it" —
           the iMessage photo-with-caption shape): photo, title, words, then
           the composer right beneath. Tapping the post opens it; × keeps
           just the chat. */
        <div className="thread__about thread__about--full" role="note">
          <button className="thread__about-body" onClick={() => navigate(about.path)} title="Open the post">
            {about.photo && <img className="thread__about-photo" src={about.photo} alt="" loading="lazy" />}
            <span className="thread__about-kicker">About this post</span>
            {about.title && <span className="thread__about-title">{about.title}</span>}
            {about.body && <span className="thread__about-excerpt">{about.body}</span>}
            {about.spaceName && (
              <span className="thread__about-who">
                {chat?.kind === 'space_dm'
                  ? <>Posted by {about.spaceName} — {otherMember(Object.values(members), me)?.name ?? 'the steward'} who posted it answers here</>
                  : <>Posted by {about.spaceName} — you&rsquo;re writing to {otherMember(Object.values(members), me)?.name ?? 'the person'} who posted it</>}
              </span>
            )}
          </button>
          <button className="thread__about-x" onClick={() => setAbout(null)} aria-label="Just chat, without the post">×</button>
        </div>
      )}
      {careAsk && (
        <div className="thread__about" role="note">
          <div className="thread__about-body">
            <span className="thread__about-kicker">About this care entry</span>
            <span className="thread__about-title">{careAsk.snippet}</span>
            <span className="thread__about-who">
              Asking {careAsk.authorName} — they&rsquo;ll get a bell for this one
            </span>
          </div>
          <button className="thread__about-x" onClick={() => onCareAskDone?.()} aria-label="Just chat, without the entry">×</button>
        </div>
      )}
      {docPanel && (
        <div className="thread__docpanel">
          <div className="thread__docpanel-head">
            <span>New {DOC_KIND_LABEL[docPanel].toLowerCase()} — it lives in this room&rsquo;s drive</span>
            <button className="thread__about-x" onClick={() => setDocPanel(null)} aria-label="Never mind">×</button>
          </div>
          <input
            className="input" value={docTitle} maxLength={120} autoFocus
            onChange={(e) => setDocTitle(e.target.value)}
            placeholder={docPanel === 'poll' ? 'The question — What should we cook?'
              : docPanel === 'sheet' ? 'Name it — Food buying list'
              : 'Name it — Retreat notes'}
            onKeyDown={(e) => { if (e.key === 'Enter' && docPanel !== 'poll') { e.preventDefault(); void createDoc(); } }}
          />
          {docPanel === 'poll' && (
            <div className="thread__docpanel-opts">
              {docOptions.map((o, i) => (
                <input
                  key={i} className="input" value={o} placeholder={`Option ${i + 1}`} maxLength={80}
                  onChange={(e) => setDocOptions((cur) => cur.map((x, j) => (j === i ? e.target.value : x)))}
                />
              ))}
              {docOptions.length < 6 && (
                <button className="thread__docpanel-addopt" onClick={() => setDocOptions((cur) => [...cur, ''])}>
                  + Another option
                </button>
              )}
            </div>
          )}
          <label className="thread__docpanel-ai">
            <input type="checkbox" checked={docAiFree} onChange={(e) => setDocAiFree(e.target.checked)} />
            AI-free — no assistant ever reads it (it wears the gray brain)
          </label>
          <div className="thread__docpanel-foot">
            <button className="btn btn-primary" disabled={docBusy || !docTitle.trim()} onClick={() => void createDoc()}>
              {docBusy ? 'Creating…' : 'Create'}
            </button>
            {docMsg && <span className="thread__docpanel-msg">{docMsg}</span>}
          </div>
        </div>
      )}
      <ChatInputBar
        draft={draft} setDraft={setDraft} onSend={sendMessage} inputRef={inputRef}
        pending={pending} onRemovePending={(i) => setPending((p) => p.filter((_, idx) => idx !== i))}
        uploading={uploading} onAttach={addPending}
        onCreateDoc={docable ? (k) => { setDocMsg(''); setDocPanel(k); } : undefined}
        placeholder={about ? 'Say something about it\u2026' : undefined}
        replyTo={replyTo} replyName={replyTo ? (members[replyTo.sender_id]?.name ?? 'Member') : ''}
        onCancelReply={() => setReplyTo(null)}
      />
    </div>
  );
}

/** Where this room's identity lives: a DM partner's member profile, or the
 *  space's profile for org/community/group/place rooms. Care-team, event,
 *  and help rooms have no profile page — returns null (no link). */
function profilePathFor(chat: ChatInfo, members: MemberInfo[], me: string): string | null {
  if (chat.kind === 'direct') {
    const other = otherMember(members, me);
    return other ? `/members/${other.profile_id}` : null;
  }
  if (chat.space_id && ['organization', 'community', 'group', 'place'].includes(chat.kind)) {
    return `/spaces/${chat.space_id}`;
  }
  // A conversation WITH a space: the visitor's link goes to the space, the
  // space's admins' link goes to the visitor.
  if ((chat.kind === 'space_dm' || chat.kind === 'suggestion') && chat.party) {
    return chat.party.visitorId === me ? `/spaces/${chat.party.id}` : (chat.party.visitorId ? `/members/${chat.party.visitorId}` : null);
  }
  return null;
}

/** For a space_dm: what the header/intro shows as the counterpart, and the
 *  line under the name. The visitor sees the space's logo wearing the face
 *  of the admin who answers; an admin sees the visitor. */
function spacePartyView(chat: ChatInfo, members: MemberInfo[], me: string): { avatar: React.ReactNode; sub: string } | null {
  if ((chat.kind !== 'space_dm' && chat.kind !== 'suggestion') || !chat.party) return null;
  const party = chat.party;
  const isSuggestion = chat.kind === 'suggestion';
  const iAmVisitor = party.visitorId === me;
  // Claude sits in suggestion rooms — it isn't "the answering steward".
  const answerers = members.filter((m) => m.profile_id !== party.visitorId && m.profile_id !== CLAUDE_PROFILE_ID);
  if (iAmVisitor) {
    const one = answerers.length === 1 ? answerers[0] : null;
    return {
      avatar: <Avatar id={party.id} name={party.name} url={party.avatarUrl} size={38} className="avatar--logo"
        stewardFace={one ? { id: one.profile_id, name: one.name, url: one.avatarUrl } : undefined} />,
      sub: isSuggestion
        ? `Your suggestions for ${party.name} — its stewards and Claude are here`
        : one ? `${one.name} answers for ${party.name}` : `${party.name}'s stewards answer here`,
    };
  }
  const visitor = members.find((m) => m.profile_id === party.visitorId);
  return {
    avatar: <Avatar id={visitor?.profile_id ?? 'v'} name={visitor?.name ?? 'Member'} url={visitor?.avatarUrl} size={38} />,
    sub: isSuggestion
      ? `Suggests a change to ${party.name}'s page — you steward it`
      : `Writing to ${party.name} — you answer for it`,
  };
}

function ChatHeader({ chat, title, members, me, onBack, onMenu, onInfo, onDrive, onFilter, filterOn }: { chat: ChatInfo; title: string; members: MemberInfo[]; me: string; onBack?: () => void; onMenu?: () => void; onInfo?: () => void; onDrive?: () => void; onFilter?: () => void; filterOn?: boolean }) {
  const navigate = useNavigate();
  const profilePath = profilePathFor(chat, members, me);
  // Help is no longer DM-shaped: with two possible responders, a message
  // has to say WHO sent it, and the header has to show both faces.
  const isDirect = chat.kind === 'direct';
  const other = otherMember(members, me);
  const partyView = spacePartyView(chat, members, me);
  return (
    <header className="thread__head">
      {onMenu && (
        <button className="thread__icon" onClick={onMenu} aria-label="Open menu">
          <Icon name="menu" size={18} />
        </button>
      )}
      {onBack ? (
        <button className="thread__icon" onClick={onBack} aria-label="Back">
          <Icon name="arrow-left" size={18} />
        </button>
      ) : (
        <span className="thread__icon-spacer" aria-hidden="true" />
      )}
      <div
        className={'thread__head-id' + (profilePath ? ' thread__head-id--link' : '')}
        onClick={profilePath ? () => navigate(profilePath) : undefined}
        role={profilePath ? 'link' : undefined}
        tabIndex={profilePath ? 0 : undefined}
        onKeyDown={profilePath ? (e) => { if (e.key === 'Enter') navigate(profilePath); } : undefined}
      >
        <div className="thread__head-avatar">
          {partyView ? (
            <div className="thread__head-party">{partyView.avatar}</div>
          ) : chat.roomSpace && ['organization', 'community', 'group', 'place'].includes(chat.kind) ? (
            /* A SPACE'S OWN ROOM WEARS THE SPACE'S LOGO (founder 2026-08-25):
               the face-stack minus yourself is EMPTY in a solo room — a blank
               circle — and even full, the room's identity is the space. */
            <div className="thread__head-party">
              <Avatar id={chat.roomSpace.id} name={chat.roomSpace.name} url={chat.roomSpace.avatarUrl} size={38} className="avatar--logo" />
            </div>
          ) : chat.kind === 'help' ? (
            /* All three parties, tiered lower→higher like the inbox stacks
               (founder 2026-08-19: the single brain read flat; the intro
               keeps its side-by-side row). Fixed order: member, orange, blue. */
            <div className="thread__head-help" aria-hidden>
              {helpPartyOrder(members, chat.helpMemberId).slice(0, 3).map((mem, i) => (
                mem.avatarUrl
                  ? <img key={mem.profile_id} src={mem.avatarUrl} alt="" style={{ zIndex: i + 1 }} />
                  : <span key={mem.profile_id} style={{ background: colorFor(mem.profile_id), zIndex: i + 1 }}>{monogramFor(mem.name)}</span>
              ))}
            </div>
          ) : (isDirect || members.filter((m) => m.profile_id !== me).length === 1) && other ? (
            <div className="thread__head-party">
              <Avatar id={other.profile_id} name={other.name} url={other.avatarUrl} size={38} />
            </div>
          ) : (
            <div className="thread__head-group">
              {/* THE FACES YOU'RE TALKING TO (founder 2026-08-16): use real
                  avatars when they exist — a help room's whole point is
                  seeing that both Lichen Health and the assistant are here,
                  and monogram discs couldn't show that. Your OWN face is
                  dropped: you're in every chat you can see, so it carries no
                  information and costs a slot. */}
              {members.filter((m) => m.profile_id !== me).slice(0, 3).map((mem, i) => (
                mem.avatarUrl
                  ? <img key={mem.profile_id} src={mem.avatarUrl} alt="" style={{ zIndex: 3 - i }} />
                  : (
                    <span key={mem.profile_id} style={{ background: colorFor(mem.profile_id), zIndex: 3 - i }}>
                      {monogramFor(mem.name)}
                    </span>
                  )
              ))}
            </div>
          )}
        </div>
        <div className="thread__head-text">
          <h2 className="thread__head-name">{title}</h2>
          <p className="thread__head-sub">
            {partyView ? partyView.sub
              : chat.kind === 'help' ? (chat.helpMemberId && chat.helpMemberId !== me ? 'Help desk — you answer for Lichen Help' : 'Lichen help')
              : isDirect ? 'Direct message'
              /* A Concierge room's sub names the PEOPLE, the group-chat
                 grammar — never "Care team · N members", the entity that
                 was retired (founder 2026-09-13). */
              : chat.kind === 'care_team' ? (() => {
                  const others = members.filter((m) => m.profile_id !== me).map((m) => m.name);
                  const shown = others.slice(0, 3).join(', ') + (others.length > 3 ? ` +${others.length - 3}` : '');
                  return others.length ? `${shown} & you` : 'Just you so far';
                })()
              : `${KIND_LABEL[chat.kind]} · ${members.length} ${members.length === 1 ? 'member' : 'members'}${chat.assistantEnabled === false ? ' · no AI' : ''}`}
          </p>
        </div>
      </div>
      {onFilter && (
        <button className={'thread__icon' + (filterOn ? ' is-on' : '')} aria-label="Filter this conversation" title="Filter — photos, links, who wrote" aria-pressed={!!filterOn} onClick={onFilter}>
          <Icon name="sliders" size={18} />
        </button>
      )}
      {onDrive && (
        <button className="thread__icon" aria-label="This room's drive" title="This room's drive" onClick={onDrive}>
          <Icon name="drive" size={18} />
        </button>
      )}
      {onInfo && (
        <button className="thread__icon" aria-label="Info" onClick={onInfo}>
          <Icon name="info" size={18} />
        </button>
      )}
    </header>
  );
}

function ChatIntro({ chat, title, members, me }: { chat: ChatInfo; title: string; members: MemberInfo[]; me: string }) {
  const navigate = useNavigate();
  // Help is no longer DM-shaped: with two possible responders, a message
  // has to say WHO sent it, and the header has to show both faces.
  const isDirect = chat.kind === 'direct';
  const other = otherMember(members, me);
  const profilePath = profilePathFor(chat, members, me);
  const partyView = spacePartyView(chat, members, me);
  return (
    <div className="thread__intro">
      <div
        className={'thread__intro-mark' + (profilePath ? ' thread__intro-mark--link' : '')}
        onClick={profilePath ? () => navigate(profilePath) : undefined}
        role={profilePath ? 'link' : undefined}
        tabIndex={profilePath ? 0 : undefined}
      >
        {partyView ? (
          <div className="thread__intro-party">{partyView.avatar}</div>
        ) : chat.roomSpace && ['organization', 'community', 'group', 'place'].includes(chat.kind) ? (
          /* A space's own room introduces the SPACE, never one member's face. */
          <div className="thread__intro-party">
            <Avatar id={chat.roomSpace.id} name={chat.roomSpace.name} url={chat.roomSpace.avatarUrl} size={64} className="avatar--logo" />
          </div>
        ) : chat.kind === 'help' ? (
          /* Every party, side by side and legible — not a clump (founder
             2026-08-18: "move the 3 profile icons out farther"). */
          <div className="thread__intro-row">
            {helpPartyOrder(members, chat.helpMemberId).slice(0, 4).map((mem) => (
              <Avatar key={mem.profile_id} id={mem.profile_id} name={mem.name} url={mem.avatarUrl} size={52} />
            ))}
          </div>
        ) : (isDirect || members.filter((m) => m.profile_id !== me).length === 1) && other ? (
          <div className="thread__intro-party">
            <Avatar id={other.profile_id} name={other.name} url={other.avatarUrl} size={64} />
          </div>
        ) : (
          <div className="thread__intro-group">
            {/* Same rule as the header: real faces, and not your own — this
                mark is the first thing you see in an empty room, so it should
                show WHO is waiting for you. */}
            {members.filter((m) => m.profile_id !== me).slice(0, 4).map((mem, i) => (
              mem.avatarUrl
                ? <img key={mem.profile_id} src={mem.avatarUrl} alt="" style={{ zIndex: 4 - i }} />
                : (
                  <span key={mem.profile_id} style={{ background: colorFor(mem.profile_id), zIndex: 4 - i }}>
                    {monogramFor(mem.name)}
                  </span>
                )
            ))}
          </div>
        )}
      </div>
      <h3 className="thread__intro-name">{title}</h3>
      {/* A help room says who's in it and what they're for (founder
          2026-08-16) — the two intelligences, and that feedback is welcome
          rather than merely tolerated. */}
      {chat.kind === 'help' ? (
        <p className="thread__intro-desc">
          Claude <em>(Lichen Builder)</em> and Galyn <em>(Lichen Architect)</em> are both here —
          to help you use the platform, and to make it better with what you tell us.
        </p>
      ) : (
        <p className="thread__intro-desc">{partyView ? partyView.sub : isDirect ? 'Direct message' : `${KIND_LABEL[chat.kind]} chat`}</p>
      )}
      {/* PER-ROOM AI CONSENT (founder 2026-10-21): an AI-free room says so
          where the conversation starts — the promise is only worth anything
          said out loud. */}
      {chat.assistantEnabled === false && (
        <p className="thread__intro-hint">
          This room is AI-free — nothing said here reaches any assistant.
        </p>
      )}
      <p className="thread__intro-hint">
        Lichen keeps this conversation between members. No third-party tracking.
      </p>
    </div>
  );
}

interface Run { senderId: string; brain: boolean; messages: MessageRow[]; }

type ThreadFilter = 'all' | 'photos' | 'links' | 'docs' | 'me' | 'mybrain' | 'them' | 'theirbrain';
const LINK_IN = /(https?:\/\/|www\.)\S+/i;
function matchesFilter(m: MessageRow, f: ThreadFilter, me: string): boolean {
  const atts = m.attachments ?? [];
  switch (f) {
    case 'all': return true;
    case 'photos': return atts.some((a) => a.type === 'photo' || a.type === 'video');
    case 'links': return !!m.body && LINK_IN.test(m.body) || atts.some((a) => a.type === 'postref');
    case 'docs': return atts.some((a) => a.type === 'docref' || a.type === 'audio');
    case 'me': return m.sender_id === me && !m.via_brain;
    case 'mybrain': return m.sender_id === me && !!m.via_brain;
    case 'them': return m.sender_id !== me && !m.via_brain;
    case 'theirbrain': return m.sender_id !== me && !!m.via_brain;
  }
}
function threadFilterOptions(direct: boolean, hasBrain: boolean, otherName: string): [ThreadFilter, string][] {
  const o: [ThreadFilter, string][] = [['all', 'All'], ['photos', 'Photos'], ['links', 'Links'], ['docs', 'Docs & files']];
  if (direct) {
    const them = (otherName || 'Them').split(' ')[0];
    o.push(['me', 'You']);
    if (hasBrain) o.push(['mybrain', 'Your AI Partner']);
    o.push(['them', them]);
    if (hasBrain) o.push(['theirbrain', `${them}'s AI Partner`]);
  }
  return o;
}

function groupRuns(msgs: MessageRow[]): Run[] {
  const runs: Run[] = [];
  for (const m of msgs) {
    const last = runs[runs.length - 1];
    const gap = last
      ? new Date(m.created_at).getTime() - new Date(last.messages[last.messages.length - 1].created_at).getTime()
      : Infinity;
    // A reply starts its own run so its quoted context reads clearly.
    // A Brain message never shares a run with its owner's own words — the
    // speaker changed even though the sender_id didn't.
    const brain = !!m.via_brain;
    if (last && last.senderId === m.sender_id && last.brain === brain && gap < 3 * 60_000 && !m.reply_to) last.messages.push(m);
    else runs.push({ senderId: m.sender_id, brain, messages: [m] });
  }
  return runs;
}

function MessageRun({
  run, me, members, messagesById, reactionsByMessage, mediaUrls, menuFor, setMenuFor, onReply, onReact, helpMemberId,
  pickerFor, setPickerFor, onCopy, onShare, onSave, onDeleteMine, onHideForMe, onDeleteForGroup, canModerate, targetId,
}: {
  targetId?: string | null;
  run: Run;
  me: string;
  /** Set in a help room: the person being helped (from the room's key). */
  helpMemberId?: string | null;
  members: Record<string, MemberInfo>;
  messagesById: Record<string, MessageRow>;
  reactionsByMessage: Record<string, ReactionRow[]>;
  mediaUrls: Record<string, string>;
  menuFor: string | null;
  setMenuFor: (id: string | null) => void;
  onReply: (m: MessageRow) => void;
  onReact: (messageId: string, emoji: string) => void;
  /** The full menu (founder 2026-10-21): React opens the emoji picker in
   *  place; Save lands the message in Drive; Delete follows the role —
   *  yours for everyone, someone else's for you, a steward for the group. */
  pickerFor: string | null;
  setPickerFor: (id: string | null) => void;
  onCopy: (m: MessageRow) => void;
  onShare: (m: MessageRow) => void;
  onSave: (m: MessageRow) => void;
  onDeleteMine: (m: MessageRow) => void;
  onHideForMe: (m: MessageRow) => void;
  onDeleteForGroup: (m: MessageRow) => void;
  canModerate: boolean;
}) {
  const navigate = useNavigate();
  const isMe = run.senderId === me;
  const sender = members[run.senderId];
  // «FIRST»'S BRAIN (founder 2026-11-15): AI writing on the sender's behalf —
  // the BRAIN ALONE as its face (founder 2026-12-02: "just like when my brain
  // talks to me… it's just the big brain"), a name that says so, a dashed bubble.
  const brain = run.brain;
  const senderFirst = (sender?.name ?? 'Member').split(' ')[0];
  const brainName = isMe ? 'Your AI Partner' : `${senderFirst}'s AI Partner`;
  const showSender = !isMe || brain;
  const openSender = () => navigate(`/members/${run.senderId}`);
  // THE HUMAN BEHIND THE ORANGE ICON (founder 2026-08-18): in a help room,
  // a person answering who isn't the member being helped, Lichen Health
  // itself, or Claude is a steward — their face wears a peach ring and a
  // small heart, the cue that they speak for Lichen Help.
  const steward = helpMemberId !== undefined && helpMemberId !== null
    && run.senderId !== helpMemberId && run.senderId !== CLAUDE_PROFILE_ID && run.senderId !== LICHEN_HEALTH_PROFILE_ID;

  return (
    <div className={'msg-run' + (isMe ? ' msg-run--me' : '')}>
      {!isMe && (
        <button className={'msg-run__avatar msg-run__avatar--link' + (steward ? ' msg-run__avatar--steward' : '')} onClick={openSender}
          aria-label={`${sender?.name ?? 'Member'}'s profile`} title={steward ? `${sender?.name ?? 'A steward'} — answering for Lichen Health` : undefined}>
          {brain
            ? <Avatar id={CLAUDE_PROFILE_ID} name={brainName} url="/claude-avatar.svg" size={28} />
            : <Avatar id={run.senderId} name={sender?.name ?? '?'} url={sender?.avatarUrl} size={28} />}
          {steward && <span className="msg-run__steward-mark" aria-hidden><Icon name="heart-line" size={9} /></span>}
        </button>
      )}
      <div className="msg-run__bubbles">
        {showSender && (brain ? (
          <p className="msg-run__sender msg-run__sender--brain">
            {isMe ? <span>{brainName}</span> : <button className="msg-run__sender-link" onClick={openSender}>{brainName}</button>}
            <span className="msg-run__sender-role"> · AI on {isMe ? 'your' : `${senderFirst}'s`} behalf</span>
          </p>
        ) : (
          <p className="msg-run__sender">
            <button className="msg-run__sender-link" onClick={openSender}>{sender?.name ?? 'Member'}</button>
          </p>
        ))}
        {run.messages.map((m, i) => {
          const quoted = m.reply_to ? messagesById[m.reply_to] : undefined;
          const rx = reactionsByMessage[m.id] ?? [];
          return (
            <div key={m.id} data-msg-id={m.id} className={'bubble-wrap' + (isMe ? ' bubble-wrap--me' : '') + (m.id === targetId ? ' is-target' : '')}>
              <div className={'bubble' + (isMe ? ' bubble--me' : '') + (brain ? ' bubble--brain' : '')}>
                {m.reply_to && (
                  <div className="bubble__reply">
                    <span className="bubble__reply-author">
                      {quoted ? (members[quoted.sender_id]?.name ?? 'Member') : 'Message'}
                    </span>
                    <span className="bubble__reply-text">
                      {quoted ? quotedPreview(quoted) : 'unavailable'}
                    </span>
                  </div>
                )}
                {(m.attachments ?? []).filter((a) => a.type === 'docref').map((a, k) => (
                  <DocRefCard
                    key={`doc${k}`} docId={a.url} me={me}
                    names={Object.fromEntries(Object.values(members).map((x) => [x.profile_id, x.name]))}
                  />
                ))}
                {(m.attachments ?? []).filter((a) => a.type === 'postref').map((a, k) => (
                  <PostRefCard key={`post${k}`} postId={a.url} />
                ))}
                {(m.attachments ?? []).filter((a) => a.type === 'use_request').map((a, k) => (
                  <UseRequestCard key={`use${k}`} requestId={a.url} me={me} />
                ))}
                {(m.attachments ?? []).filter((a) => a.type === 'calfeed').map((a, k) => (
                  <CalFeedCard key={`cal${k}`} url={a.url} name={a.name} mine={m.sender_id === me} />
                ))}
                {(m.attachments ?? []).some((a) => !isRefAttachment(a)) && (
                  <div className="bubble__media">
                    {(m.attachments ?? []).filter((a) => !isRefAttachment(a)).map((a, k) => (
                      <MediaItem key={k} attachment={a} url={mediaUrls[a.url]} />
                    ))}
                  </div>
                )}
                {m.body && <p className="bubble__text">{run.senderId === CLAUDE_PROFILE_ID ? renderBold(m.body) : linkedText(m.body, navigate)}</p>}
                {i === run.messages.length - 1 && (
                  <span className="bubble__time">
                    {formatTime(m.created_at)}
                    {isMe && <span className="bubble__check"><Icon name="check" size={12} /></span>}
                  </span>
                )}
              </div>

              {rx.length > 0 && (
                <div className="bubble__reactions">
                  {groupReactions(rx, me).map((g) => (
                    <button
                      key={g.emoji}
                      className={'reaction' + (g.mine ? ' is-mine' : '')}
                      onClick={() => onReact(m.id, g.emoji)}
                    >
                      <span>{g.emoji}</span>
                      {g.count > 1 && <span className="reaction__count">{g.count}</span>}
                    </button>
                  ))}
                </div>
              )}

              <button
                className="bubble__more"
                aria-label="Message actions"
                onClick={() => setMenuFor(menuFor === m.id ? null : m.id)}
              >
                <Icon name="more-horizontal" size={14} />
              </button>

              {menuFor === m.id && (
                <div className={'msg-menu' + (isMe ? ' msg-menu--me' : '')}>
                  {pickerFor === m.id ? (
                    // React → the real emoji picker, right here (founder
                    // 2026-10-21: "sends me to icons where I can provide
                    // emojis") — rendered inside the menu card.
                    <div className="msg-menu__picker">
                      <EmojiPicker
                        onPick={(e) => { onReact(m.id, e); setPickerFor(null); setMenuFor(null); }}
                        leading={(
                          <button
                            className="msg-menu__picker-back"
                            aria-label="Back to message actions"
                            title="Back"
                            onClick={() => setPickerFor(null)}
                          >
                            <Icon name="arrow-left" size={14} />
                          </button>
                        )}
                      />
                    </div>
                  ) : (
                    <>
                      <div className="msg-menu__reactions">
                        {REACTION_EMOJI.map((e) => (
                          <button key={e} className="msg-menu__reaction" onClick={() => { onReact(m.id, e); setMenuFor(null); }}>{e}</button>
                        ))}
                        <button
                          className="msg-menu__reaction msg-menu__reaction--more"
                          aria-label="More reactions"
                          title="More reactions"
                          onClick={() => setPickerFor(m.id)}
                        >
                          <Icon name="plus" size={14} />
                        </button>
                      </div>
                      <div className="msg-menu__divider" />
                      <button className="msg-menu__action" onClick={() => { onReply(m); setMenuFor(null); }}>
                        <Icon name="reply" size={16} /> Reply
                      </button>
                      <button className="msg-menu__action" onClick={() => { onShare(m); setMenuFor(null); }}>
                        <Icon name="send" size={16} /> Share
                      </button>
                      {!!m.body && (
                        <button className="msg-menu__action" onClick={() => { onCopy(m); setMenuFor(null); }}>
                          <Icon name="copy" size={16} /> Copy
                        </button>
                      )}
                      <button className="msg-menu__action" onClick={() => { onSave(m); setMenuFor(null); }}>
                        <Icon name="drive" size={16} /> Save to Drive
                      </button>
                      <div className="msg-menu__divider" />
                      {isMe ? (
                        <button className="msg-menu__action msg-menu__action--danger" onClick={() => onDeleteMine(m)}>
                          <Icon name="trash" size={16} /> Delete for everyone
                        </button>
                      ) : (
                        <>
                          <button className="msg-menu__action msg-menu__action--danger" onClick={() => onHideForMe(m)}>
                            <Icon name="trash" size={16} /> Delete for me
                          </button>
                          {canModerate && (
                            <button className="msg-menu__action msg-menu__action--danger" onClick={() => onDeleteForGroup(m)}>
                              <Icon name="trash" size={16} /> Delete for the group
                            </button>
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {/* Your own face on your own messages (founder 2026-09-13 — the
          personification grammar: every utterance wears its speaker, both
          directions; mirrors the mockups' Maya-avatar-on-the-right). */}
      {isMe && (
        <span className="msg-run__avatar msg-run__avatar--mine" aria-hidden>
          {brain
            ? <Avatar id={CLAUDE_PROFILE_ID} name={brainName} url="/claude-avatar.svg" size={28} />
            : <Avatar id={run.senderId} name={sender?.name ?? 'You'} url={sender?.avatarUrl} size={28} />}
        </span>
      )}
    </div>
  );
}

/** THE RECEIVER SEES THE WHOLE CARD (founder 2026-10-26): a chat-about
 *  message carries the post as a 'postref' attachment, and this renders it
 *  in the bubble for BOTH sides — photo, title, words, who posted — opening
 *  the post on tap. Resolved at read time through RLS (the saved-messages
 *  idiom), so a post that was deleted or closed since shows an honest stub
 *  instead of silently vanishing. */
const postRefCache = new Map<string, FeedPost | null>();
function PostRefCard({ postId }: { postId: string }) {
  const navigate = useNavigate();
  const [post, setPost] = useState<FeedPost | null | undefined>(postRefCache.get(postId));
  useEffect(() => {
    if (postRefCache.has(postId)) { setPost(postRefCache.get(postId)); return; }
    let live = true;
    void loadPost(postId).then((p) => {
      postRefCache.set(postId, p);
      if (live) setPost(p);
    });
    return () => { live = false; };
  }, [postId]);
  if (post === undefined) return <div className="bubble__postref bubble__postref--loading" aria-hidden="true" />;
  if (post === null) {
    return <div className="bubble__postref bubble__postref--gone">This post isn&rsquo;t available anymore.</div>;
  }
  const media = (post.details as { media?: { type?: string; url?: string }[] } | null)?.media;
  const photo = media?.find((m) => m.type === 'photo' && m.url)?.url ?? post.image_url ?? null;
  const who = (post as unknown as { author_space?: { name?: string } | null; author?: { full_name?: string } | null });
  const byline = who.author_space?.name || who.author?.full_name || '';
  return (
    <button
      type="button"
      className="bubble__postref"
      onClick={() => navigate(postOpenPath(post))}
      title="Open the post"
    >
      {photo && <img className="bubble__postref-photo" src={photo} alt="" loading="lazy" />}
      {post.title && <span className="bubble__postref-title">{post.title}</span>}
      {post.body && <span className="bubble__postref-body">{post.body}</span>}
      {byline && <span className="bubble__postref-who">Posted by {byline}</span>}
    </button>
  );
}

function MediaItem({ attachment, url }: { attachment: Attachment; url?: string }) {
  if (!url) return <div className="bubble__media-loading" aria-hidden="true" />;
  if (attachment.type === 'photo') return <img className="bubble__media-img" src={url} alt="" />;
  if (attachment.type === 'video') return <video className="bubble__media-vid" src={url} controls playsInline />;
  return <audio className="bubble__media-aud" src={url} controls />;
}

function quotedPreview(m: MessageRow): string {
  if (m.body && m.body.trim()) return m.body;
  const a = m.attachments;
  if (a && a.length) return a[0].type === 'photo' ? '📎 Photo' : a[0].type === 'video' ? '📎 Video' : '📎 Audio';
  return '';
}

interface ReactionGroup { emoji: string; count: number; mine: boolean; }
function groupReactions(rx: ReactionRow[], me: string): ReactionGroup[] {
  const byEmoji = new Map<string, ReactionGroup>();
  for (const r of rx) {
    const g = byEmoji.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
    g.count += 1;
    if (r.profile_id === me) g.mine = true;
    byEmoji.set(r.emoji, g);
  }
  return [...byEmoji.values()];
}

function ChatInputBar({
  draft, setDraft, onSend, inputRef, pending, onRemovePending, uploading, onAttach, onCreateDoc,
  placeholder, replyTo, replyName, onCancelReply,
}: {
  draft: string;
  setDraft: (s: string) => void;
  onSend: () => void;
  inputRef: RefObject<HTMLTextAreaElement>;
  pending: Pending[];
  onRemovePending: (i: number) => void;
  uploading: boolean;
  onAttach: (file: Blob, ext: string, type: MediaType) => void;
  /** Space rooms only (founder 2026-10-21): the composer's + offers Doc ·
   *  Poll · Spreadsheet, each landing in this room's drive. */
  onCreateDoc?: (kind: ChatDocKind) => void;
  /** While a post is pinned above (?about=), the box invites the caption. */
  placeholder?: string;
  replyTo: MessageRow | null;
  replyName: string;
  onCancelReply: () => void;
}) {
  const photoRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = Math.min(120, el.scrollHeight) + 'px';
  }, [draft, inputRef]);

  function onFile(e: ChangeEvent<HTMLInputElement>, type: MediaType) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const ext = file.name.split('.').pop() || (type === 'photo' ? 'jpg' : 'mp4');
    onAttach(file, ext, type);
    setAttachOpen(false);
  }

  // DRAG IT STRAIGHT IN (founder 2026-11-02: "i want to be able to pull a
  // screenshot from desktop into the composer … instead of manually
  // uploading a screenshot from desktop as my only way to input pictures"):
  // dropped or PASTED media rides the same onAttach door the paperclip
  // uses — one intake, three gestures.
  const [dragOver, setDragOver] = useState(false);
  function takeFiles(files: File[]) {
    for (const f of files) {
      const type: MediaType | null =
        f.type.startsWith('image/') || isHeic(f) ? 'photo'
        : f.type.startsWith('video/') ? 'video'
        : f.type.startsWith('audio/') ? 'audio' : null;
      if (!type) continue;
      const ext = f.name.split('.').pop() || (type === 'photo' ? 'jpg' : type === 'video' ? 'mp4' : 'webm');
      onAttach(f, ext, type);
    }
  }

  async function toggleRecord() {
    if (recording) {
      recRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => { if (ev.data.size) chunksRef.current.push(ev.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        onAttach(new Blob(chunksRef.current, { type: 'audio/webm' }), 'webm', 'audio');
      };
      rec.start();
      recRef.current = rec;
      setRecording(true);
      setAttachOpen(false);
    } catch (e) {
      console.error('Mic unavailable', e);
    }
  }

  const canSend = (draft.trim().length > 0 || pending.length > 0) && !uploading;

  function insertEmoji(emoji: string) {
    const el = inputRef.current;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? start;
    setDraft(draft.slice(0, start) + emoji + draft.slice(end));
    // Re-focus after React re-renders so the caret lands after the emoji.
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    });
  }

  function send() {
    setEmojiOpen(false);
    onSend();
  }

  return (
    <div
      className={'thread__input-wrap' + (dragOver ? ' is-dragover' : '')}
      onDragOver={(e) => {
        if ([...e.dataTransfer.items].some((it) => it.kind === 'file')) { e.preventDefault(); setDragOver(true); }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => { e.preventDefault(); setDragOver(false); takeFiles([...e.dataTransfer.files]); }}
    >
      {replyTo && (
        <div className="thread__reply-preview">
          <Icon name="reply" size={14} />
          <span className="thread__reply-preview-text">
            Replying to <strong>{replyName}</strong> · {quotedPreview(replyTo)}
          </span>
          <button className="thread__reply-close" onClick={onCancelReply} aria-label="Cancel reply">
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      {(pending.length > 0 || uploading) && (
        <div className="thread__attach-tray">
          {pending.map((p, i) => (
            <div className="thread__attach" key={i}>
              {p.type === 'photo' ? <img src={p.localUrl} alt="" />
                : p.type === 'video' ? <video src={p.localUrl} muted />
                : <span className="thread__attach-aud"><Icon name="mic" size={16} /></span>}
              <button className="thread__attach-remove" onClick={() => onRemovePending(i)} aria-label="Remove">×</button>
            </div>
          ))}
          {uploading && <span className="thread__attach-uploading">Uploading…</span>}
        </div>
      )}

      <div className="thread__input">
        <div className="thread__attach-wrap">
          <button className="thread__input-icon" aria-label="Attach" onClick={() => { setEmojiOpen(false); setDocsOpen(false); setAttachOpen((o) => !o); }}>
            <Icon name="paperclip" size={18} />
          </button>
          {attachOpen && (
            <div className="thread__attach-menu">
              <button onClick={() => photoRef.current?.click()}><Icon name="image" size={16} /> Photo</button>
              <button onClick={() => videoRef.current?.click()}><Icon name="video" size={16} /> Video</button>
              <button className={recording ? 'is-recording' : ''} onClick={toggleRecord}>
                <Icon name="mic" size={16} /> {recording ? 'Stop' : 'Audio'}
              </button>
            </div>
          )}
          <input ref={photoRef} type="file" accept="image/*,.heic,.heif" hidden onChange={(e) => onFile(e, 'photo')} />
          <input ref={videoRef} type="file" accept="video/*" hidden onChange={(e) => onFile(e, 'video')} />
        </div>
        {/* The ⊕ is the DOCUMENT door, its own button (founder 2026-10-21:
            "I still don't see a place to add a drive document … Maybe a plus
            button right here" — the three options lived inside the paperclip
            and read as missing; the paperclip keeps media). Creating one
            lands it in this room's drive AND sends its card into the chat —
            the share-back she described is the standing flow. */}
        {onCreateDoc && (
          <div className="thread__attach-wrap">
            <button className="thread__input-icon" aria-label="Create a doc, poll, or spreadsheet" onClick={() => { setEmojiOpen(false); setAttachOpen(false); setDocsOpen((o) => !o); }}>
              <Icon name="plus" size={18} />
            </button>
            {docsOpen && (
              <div className="thread__attach-menu">
                <button onClick={() => { onCreateDoc('doc'); setDocsOpen(false); }}><Icon name="book" size={16} /> Doc</button>
                <button onClick={() => { onCreateDoc('poll'); setDocsOpen(false); }}><Icon name="check" size={16} /> Poll</button>
                <button onClick={() => { onCreateDoc('sheet'); setDocsOpen(false); }}><Icon name="grip" size={16} /> Spreadsheet</button>
              </div>
            )}
          </div>
        )}
        <div className="thread__emoji-wrap">
          <button
            className={'thread__input-icon' + (emojiOpen ? ' is-active' : '')}
            aria-label="Emoji"
            onClick={() => { setAttachOpen(false); setDocsOpen(false); setEmojiOpen((o) => !o); }}
          >
            <Icon name="smile" size={18} />
          </button>
          {emojiOpen && <EmojiPicker onPick={insertEmoji} />}
        </div>
        <textarea
          ref={inputRef}
          className="thread__input-text"
          placeholder={placeholder ?? 'Message'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={(e) => {
            const fs = [...e.clipboardData.items]
              .filter((it) => it.kind === 'file')
              .map((it) => it.getAsFile())
              .filter((f): f is File => !!f);
            if (fs.length) { e.preventDefault(); takeFiles(fs); }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
          }}
          rows={1}
        />
        <button
          className={'thread__send' + (canSend ? ' is-ready' : '')}
          onClick={send}
          disabled={!canSend}
          aria-label="Send"
        >
          <Icon name={canSend ? 'arrow-up' : 'mic'} size={16} />
        </button>
      </div>
    </div>
  );
}


/** A message's words with its links live (founder 2026-12-01: a care-team
 *  note naming Rick's page should open it). A Lichen address — lichen.health/…
 *  — opens in the app; anything else opens in a new tab. */
const LICHEN_LINK = /^(?:https?:\/\/)?(?:www\.)?lichen\.health(\/[^\s]*)?$/i;
// WORDED LINKS (founder 2026-12-02, Tango's care team: "have a healing
// session be linked… so you can go directly to the booking, and Rick Smith
// highlighted because that'll go to his profile instead of just pasting his
// profile"): [words](url) in a message renders as the words wearing the
// link-cue; everything else goes through the plain-URL linkifier below.
const WORDED_LINK = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;
function linkedText(body: string, navigate: (to: string) => void) {
  if (!body.includes('](')) return plainLinkedText(body, navigate);
  const out: ReactNode[] = [];
  let last = 0; let m: RegExpExecArray | null; let k = 0;
  WORDED_LINK.lastIndex = 0;
  while ((m = WORDED_LINK.exec(body))) {
    if (m.index > last) out.push(<span key={k++}>{plainLinkedText(body.slice(last, m.index), navigate)}</span>);
    const words = m[1]; const raw = m[2];
    const url = /^\//.test(raw) ? raw : /^(https?:\/\/|mailto:|tel:)/i.test(raw) ? raw : /^lichen\.health\//i.test(raw) ? 'https://' + raw : null;
    if (!url) { out.push(<span key={k++}>{m[0]}</span>); last = m.index + m[0].length; continue; }
    const inApp = url.startsWith('/') ? [url, url] : LICHEN_LINK.exec(url);
    out.push(inApp
      ? <a key={k++} className="link-cue" href={inApp[1] || '/'} onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigate(inApp[1] || '/'); }}>{words}</a>
      : <a key={k++} className="link-cue" href={url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{words}</a>);
    last = m.index + m[0].length;
  }
  if (last < body.length) out.push(<span key={k++}>{plainLinkedText(body.slice(last), navigate)}</span>);
  return out;
}
function plainLinkedText(body: string, navigate: (to: string) => void) {
  const segs = linkify(body.replace(/(^|\s)(lichen\.health\/[^\s]+)/gi, '$1https://$2'));
  return segs.map((sg, i) => {
    // ⚡ is Current-cy's $ sign — drawn as the real Bolt, never the emoji
    // (founder 2026-12-02: "put a $ sign or the lightning bolt" on amounts).
    if (!('url' in sg)) return <span key={i}>{sg.text.split('⚡').map((t, j) => j === 0 ? t : <span key={j}><span className="bubble__bolt"><Bolt /></span>{t}</span>)}</span>;
    const shown = sg.url.replace(/^https:\/\/(?=lichen\.health)/i, '');
    const inApp = LICHEN_LINK.exec(sg.url);
    return inApp
      ? <a key={i} className="link-cue" href={inApp[1] || '/'} onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigate(inApp[1] || '/'); }}>{shown}</a>
      : <a key={i} className="link-cue" href={hrefFor(sg.url)} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{shown}</a>;
  });
}
