import { supabase } from './supabase';

/** DELIVERIES ALONG ROUTES (founder 2026-12-05: "I'm going to be going from
 *  this town to this town on this day at this time. And if there are other
 *  exchanges along that route, it can match you with other pickups and
 *  deliveries… DoorDash, but for everything"). Town-to-town requests; people
 *  whose travel posts pass both towns get a bell and see them first.
 *  Payment is the requester's own tap (pay_delivery → send_currentcy). */
export type DeliveryStatus = 'open' | 'matched' | 'delivered' | 'paid' | 'cancelled';
export interface Delivery {
  id: string; requester_id: string; carrier_id: string | null; exchange_id: string | null; post_id: string | null;
  what: string; pickup_place: string; dropoff_place: string; by_date: string | null;
  pay_cents: number | null; note: string | null; status: DeliveryStatus; created_at: string;
  requester: { full_name: string | null } | null; carrier: { full_name: string | null } | null;
}
export interface DeliveryOffer { id: string; request_id: string; carrier_id: string; note: string | null; status: string; carrier: { full_name: string | null } | null }

const COLS = 'id, requester_id, carrier_id, exchange_id, post_id, what, pickup_place, dropoff_place, by_date, pay_cents, note, status, created_at, requester:profiles!delivery_requests_requester_id_fkey(full_name), carrier:profiles!delivery_requests_carrier_id_fkey(full_name)';

export async function myDeliveries(me: string): Promise<{ asked: Delivery[]; carrying: Delivery[] }> {
  const { data, error } = await supabase.from('delivery_requests').select(COLS)
    .or(`requester_id.eq.${me},carrier_id.eq.${me}`).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(60);
  if (error) { console.warn('myDeliveries:', error.message); return { asked: [], carrying: [] }; }
  const rows = (data ?? []) as unknown as Delivery[];
  return { asked: rows.filter((r) => r.requester_id === me), carrying: rows.filter((r) => r.carrier_id === me && r.requester_id !== me) };
}
export async function openDeliveries(me: string): Promise<Delivery[]> {
  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await supabase.from('delivery_requests').select(COLS)
    .eq('status', 'open').neq('requester_id', me).or(`by_date.is.null,by_date.gte.${today}`)
    .order('created_at', { ascending: false }).limit(30);
  if (error) return [];
  return (data ?? []) as unknown as Delivery[];
}
export async function onMyRoutes(): Promise<{ request_id: string; travel_post_id: string; route: string; score: number }[]> {
  const { data } = await supabase.rpc('deliveries_on_my_routes');
  return (data ?? []) as { request_id: string; travel_post_id: string; route: string; score: number }[];
}
export async function offersFor(requestIds: string[]): Promise<DeliveryOffer[]> {
  if (!requestIds.length) return [];
  const { data } = await supabase.from('delivery_offers')
    .select('id, request_id, carrier_id, note, status, carrier:profiles!delivery_offers_carrier_id_fkey(full_name)')
    .in('request_id', requestIds).eq('status', 'offered');
  return (data ?? []) as unknown as DeliveryOffer[];
}
export async function myOffers(me: string): Promise<Set<string>> {
  const { data } = await supabase.from('delivery_offers').select('request_id').eq('carrier_id', me).eq('status', 'offered');
  return new Set(((data ?? []) as { request_id: string }[]).map((r) => r.request_id));
}

export async function askDelivery(me: string, d: {
  what: string; pickup: string; dropoff: string; byDate?: string | null; payCents?: number | null; note?: string | null;
  exchangeId?: string | null; postId?: string | null;
}): Promise<void> {
  const what = d.what.trim(), pickup = d.pickup.trim(), dropoff = d.dropoff.trim();
  if (!what) throw new Error('What needs carrying?');
  if (pickup.length < 2 || dropoff.length < 2) throw new Error('Which towns — from and to?');
  const { error } = await supabase.from('delivery_requests').insert({
    requester_id: me, what: what.slice(0, 160), pickup_place: pickup.slice(0, 80), dropoff_place: dropoff.slice(0, 80),
    by_date: d.byDate || null, pay_cents: d.payCents != null && d.payCents > 0 ? Math.round(d.payCents) : null,
    note: d.note?.trim().slice(0, 500) || null, exchange_id: d.exchangeId ?? null, post_id: d.postId ?? null,
  });
  if (error) throw new Error(error.message);
}
async function rpc(fn: string, args: Record<string, unknown>) {
  const { error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
}
export const offerDelivery = (id: string, note?: string, travelPost?: string | null) => rpc('offer_delivery', { p_request: id, p_travel_post: travelPost ?? null, p_note: note ?? null });
export const acceptOffer = (offerId: string) => rpc('accept_delivery_offer', { p_offer: offerId });
export const markDelivered = (id: string) => rpc('set_delivery_status', { p_request: id, p_status: 'delivered' });
export const cancelDelivery = (id: string) => rpc('set_delivery_status', { p_request: id, p_status: 'cancelled' });
export const withdrawOffer = (id: string) => rpc('set_delivery_status', { p_request: id, p_status: 'withdraw' });
export const payDelivery = (id: string) => rpc('pay_delivery', { p_request: id });
