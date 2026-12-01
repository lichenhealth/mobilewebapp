import { supabase } from './supabase';

/** PER-KIND NOTIFICATION SETTINGS (founder 2026-12-01): In app / Email / Phone
 *  for each kind of notification. The catalog (notification_kinds) and the
 *  resolver (notification_channels) live in the database, so Profile, the
 *  Brain's `notification_settings` tool, notify(), send-notification-email and
 *  send-push all read ONE rule. A channel left unset follows the member's
 *  overall choice (profiles.notification_pref). */

export type NotifChannel = 'in_app' | 'email' | 'push';

export interface NotifKindSetting {
  kind: string;
  grp: string;
  label: string;
  hint: string | null;
  sort: number;
  in_app: boolean;
  email: boolean;
  push: boolean;
  in_app_set: boolean;
  email_set: boolean;
  push_set: boolean;
}

/** Every kind, with what this member gets on each channel. */
export async function loadNotificationSettings(): Promise<NotifKindSetting[]> {
  const { data, error } = await supabase.rpc('my_notification_settings');
  if (error) throw error;
  return (data as NotifKindSetting[] | null) ?? [];
}

/** Flip one channel for one or more kinds (the member's own row; RLS-scoped). */
export async function setNotificationChannel(
  me: string, kinds: string[], channel: NotifChannel, on: boolean,
): Promise<void> {
  if (!kinds.length) return;
  const { data: existing, error: e1 } = await supabase.from('notification_prefs')
    .select('kind, in_app, email, push').eq('profile_id', me).in('kind', kinds);
  if (e1) throw e1;
  const have = new Map((existing as { kind: string; in_app: boolean | null; email: boolean | null; push: boolean | null }[] | null ?? [])
    .map((r) => [r.kind, r]));
  const rows = kinds.map((kind) => ({
    profile_id: me, kind,
    in_app: have.get(kind)?.in_app ?? null,
    email: have.get(kind)?.email ?? null,
    push: have.get(kind)?.push ?? null,
    [channel]: on,
    updated_at: new Date().toISOString(),
  }));
  const { error } = await supabase.from('notification_prefs').upsert(rows, { onConflict: 'profile_id,kind' });
  if (error) throw error;
}

/** Back to following the overall setting for every kind. */
export async function resetNotificationSettings(me: string): Promise<void> {
  const { error } = await supabase.from('notification_prefs').delete().eq('profile_id', me);
  if (error) throw error;
}
