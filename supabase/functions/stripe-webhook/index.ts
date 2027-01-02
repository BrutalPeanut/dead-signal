// Stripe → Final Transmission: records paid checkouts (and refunds) in public.purchases.
// Deployed with verify_jwt = false: Stripe can't send a Supabase token.
// Purchases don't trust the payload: the Checkout Session is re-read from Stripe with
// STRIPE_SECRET_KEY (a restricted key with Checkout Sessions access is enough), so a forged or
// unsigned request can at most re-record a session Stripe itself says is paid. Refunds take an
// item back, so they still need a valid signature (STRIPE_WEBHOOK_SECRET, whsec_...).
// Events to send from Stripe: checkout.session.completed, checkout.session.async_payment_succeeded,
// charge.refunded.

const enc = new TextEncoder();
const TOLERANCE_S = 300;

async function verify(payload: string, header: string, secret: string): Promise<boolean> {
  const parts = header.split(',').map((p) => p.split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - Number(t)) > TOLERANCE_S) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${t}.${payload}`)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
  // constant-time compare
  return sigs.some((s) => s.length === hex.length && [...s].reduce((d, c, i) => d | (c.charCodeAt(0) ^ hex.charCodeAt(i)), 0) === 0);
}

const STRIPE_VERSION = '2026-04-22.dahlia';
const PRODUCTS = new Set(['recruit', 'starter', 'supply', 'pass', 'adfree', 'card', 'pack5', 'pack10', 'pack15']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '';
  const key = Deno.env.get('STRIPE_SECRET_KEY') ?? '';
  const payload = await req.text();
  const signed = !!secret && (await verify(payload, req.headers.get('stripe-signature') ?? '', secret));

  let ev: { type?: string; livemode?: boolean; data?: { object?: Record<string, unknown> } };
  try {
    ev = JSON.parse(payload);
  } catch {
    return new Response('bad json', { status: 400 });
  }
  const sb = Deno.env.get('SUPABASE_URL')!;
  const sk = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const db = (path: string, init: RequestInit) =>
    fetch(`${sb}/rest/v1/${path}`, { ...init, headers: { apikey: sk, Authorization: `Bearer ${sk}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });

  if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') {
    const id = String(ev.data?.object?.id ?? '');
    if (!/^cs_(live|test)_[A-Za-z0-9]+$/.test(id) || !key) return new Response('bad session', { status: 400 });
    // the source of truth is Stripe, not the request body
    const got = await fetch(`https://api.stripe.com/v1/checkout/sessions/${id}`, { headers: { Authorization: `Bearer ${key}`, 'Stripe-Version': STRIPE_VERSION } });
    if (got.status === 404) return new Response('unknown session', { status: 400 });
    if (!got.ok) {
      console.error('session lookup failed', got.status);
      return new Response('lookup failed', { status: 502 }); // Stripe retries
    }
    const s = await got.json();
    if (s.payment_status !== 'paid') return new Response('pending'); // async methods finish later
    const product = s.metadata?.product;
    if (!PRODUCTS.has(product) || !UUID.test(s.client_reference_id ?? '')) {
      console.error('unrecognised checkout', s.id);
      return new Response('ignored');
    }
    const row = {
      id: s.id,
      player_id: s.client_reference_id,
      product,
      season: product === 'pass' ? Number(s.metadata?.season ?? 0) : null,
      amount: s.amount_total ?? 0,
      currency: s.currency ?? 'usd',
      livemode: !!s.livemode,
      payment_intent: typeof s.payment_intent === 'string' ? s.payment_intent : (s.payment_intent?.id ?? null),
    };
    const r = await db('purchases', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(row) });
    if (!r.ok) {
      console.error('insert failed', r.status, await r.text());
      return new Response('db error', { status: 500 }); // Stripe retries
    }
  } else if (ev.type === 'charge.refunded') {
    if (!signed) return new Response('bad signature', { status: 400 });
    const c = ev.data!.object as { refunded?: boolean; payment_intent?: string | { id: string } };
    // only a full refund takes the item back
    if (c.refunded && c.payment_intent) {
      const pi = typeof c.payment_intent === 'string' ? c.payment_intent : c.payment_intent.id;
      const r = await db(`purchases?payment_intent=eq.${encodeURIComponent(pi)}&refunded_at=is.null`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ refunded_at: new Date().toISOString() }) });
      if (!r.ok) return new Response('db error', { status: 500 });
    }
  }
  return new Response('ok');
});
