import Stripe from 'stripe';
import { kvGet, kvSet } from './kv.js';
import { ConfigError } from './errors.js';

// The key layout lives in stripeKeys.ts so the entitlement check can read a
// subscription without importing this file, and the Stripe SDK with it.
import { stripeMode, subscriptionKey, customerKey, isActiveStatus } from './stripeKeys.js';

export type Plan = 'monthly' | 'annual';

/** See todo.md for the open decision on what exactly a subscription gates. */
const PLAN_CONFIG: Record<Plan, { unitAmount: number; interval: Stripe.PriceCreateParams.Recurring.Interval }> = {
  monthly: { unitAmount: 299, interval: 'month' }, // 2.99 EUR/month (same as iOS)
  annual: { unitAmount: 2000, interval: 'year' }, // 20 EUR/year
};

// Keyed by plan + amount so a future price change here automatically creates
// (and caches) a fresh Stripe Price instead of silently keeping checkouts on
// a stale cached price_id from before the change.
const priceIdCacheKey = (plan: Plan) => `stripe:${stripeMode()}:price_id:${plan}:${PLAN_CONFIG[plan].unitAmount}`;

let stripeClient: Stripe | null = null;

function getStripe(): Stripe {
  if (stripeClient) return stripeClient;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new ConfigError('STRIPE_SECRET_KEY is not set');
  stripeClient = new Stripe(key);
  return stripeClient;
}

/** What the charge is called on the customer's bank or card statement.
 *
 * Set per product rather than left to the Stripe account's default, because
 * the account is shared with other apps from the same business — the default
 * has to name the company, which tells a Brifo subscriber nothing. A parent
 * seeing an unrecognised €2.99 line weeks later disputes it; the domain lets
 * them look it up instead.
 *
 * Stripe's constraints: at most 22 characters, at least one letter, and none
 * of `< > \ " '`. It is rendered in capitals regardless of what's written
 * here, and only applies to subscription payments — which is all Brifo has. */
const STATEMENT_DESCRIPTOR = 'MYBRIFO.COM';

/** Creates each plan's Product/Price once (on whichever request needs it
 * first) and caches the id in KV, so repeated checkouts reuse the same Price
 * instead of accumulating duplicates. Set STRIPE_PRICE_ID to skip this and
 * pin the monthly plan to an id created by hand instead. */
async function getOrCreatePriceId(stripe: Stripe, plan: Plan): Promise<string> {
  if (plan === 'monthly') {
    const pinned = process.env.STRIPE_PRICE_ID;
    if (pinned) return pinned;
  }

  const cacheKey = priceIdCacheKey(plan);
  const cached = await kvGet<string>(cacheKey);
  if (cached) return cached;

  const { unitAmount, interval } = PLAN_CONFIG[plan];
  const product = await stripe.products.create({
    name: plan === 'annual' ? 'Brifo Premium (jährlich)' : 'Brifo Premium',
    statement_descriptor: STATEMENT_DESCRIPTOR,
  });
  const price = await stripe.prices.create({
    product: product.id,
    currency: 'eur',
    unit_amount: unitAmount,
    recurring: { interval },
  });
  await kvSet(cacheKey, price.id);
  return price.id;
}

async function getOrCreateCustomerId(stripe: Stripe, userId: string, email: string): Promise<string> {
  const cached = await kvGet<string>(customerKey(userId));
  if (cached) return cached;

  const customer = await stripe.customers.create({ email, metadata: { supabase_user_id: userId } });
  await kvSet(customerKey(userId), customer.id);
  return customer.id;
}

export async function createCheckoutSession(
  userId: string,
  email: string,
  successUrl: string,
  cancelUrl: string,
  plan: Plan = 'monthly',
): Promise<string> {
  const stripe = getStripe();
  const [priceId, customerId] = await Promise.all([
    getOrCreatePriceId(stripe, plan),
    getOrCreateCustomerId(stripe, userId, email),
  ]);

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: customerId,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: successUrl,
    cancel_url: cancelUrl,
    client_reference_id: userId,
  });

  if (!session.url) throw new Error('Stripe did not return a checkout URL');
  return session.url;
}

/** Stripe's own hosted page for an existing customer to view their
 * subscription, update payment details, or cancel — no custom cancellation
 * UI/logic needed on our side. Requires the customer to already exist (i.e.
 * they've been through checkout at least once), which is why the caller
 * gates this on an active subscription. */
export async function createBillingPortalSession(userId: string, email: string, returnUrl: string): Promise<string> {
  const stripe = getStripe();
  const customerId = await getOrCreateCustomerId(stripe, userId, email);

  const session = await stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: returnUrl,
  });

  return session.url;
}

export interface SubscriptionStatus {
  active: boolean;
  currentPeriodEnd: string | null;
}

export async function getSubscriptionStatus(userId: string): Promise<SubscriptionStatus> {
  const stored = await kvGet<{ status: Stripe.Subscription.Status; currentPeriodEnd: string }>(subscriptionKey(userId));
  if (!stored) return { active: false, currentPeriodEnd: null };
  return { active: isActiveStatus(stored.status), currentPeriodEnd: stored.currentPeriodEnd };
}

/** How long to remember "Stripe says they are not subscribed either", so a
 * non-subscriber with a customer record does not cause a Stripe call on every
 * status poll. Short enough that a fresh subscription is picked up quickly. */
const NO_SUBSCRIPTION_TTL_SECONDS = 5 * 60;
const recheckedKey = (userId: string) => `stripe:${stripeMode()}:nosub:${userId}`;

/** Resolves entitlement from KV, and asks Stripe itself when KV says no.
 *
 * KV is written by the webhook and by nothing else, which made the webhook a
 * single point of failure with the worst possible failure mode: the customer
 * pays, Stripe is happy, and the app keeps showing them the paywall with no
 * way back. A wrong STRIPE_WEBHOOK_SECRET is answered with a 400, which
 * Stripe does not retry — so that state is permanent, and the only repair is
 * someone editing the database by hand.
 *
 * Stripe is the authority on whether someone is paying, so when our copy says
 * no, ask the authority before turning a paying customer away. The result is
 * written back under the same key the webhook uses, so this costs one Stripe
 * call and everything downstream — including the entitlement check on every
 * scan, which never loads this file — sees it immediately.
 *
 * Nothing here fires for an account that has never been to checkout: no
 * customer id in KV, no call. */
export async function resolveSubscriptionStatus(
  userId: string,
): Promise<SubscriptionStatus & { recoveredFromStripe: boolean }> {
  const stored = await getSubscriptionStatus(userId);
  if (stored.active) return { ...stored, recoveredFromStripe: false };

  const customerId = await kvGet<string>(customerKey(userId));
  if (!customerId) return { ...stored, recoveredFromStripe: false };

  if (await kvGet<boolean>(recheckedKey(userId))) return { ...stored, recoveredFromStripe: false };

  let subscriptions: Stripe.Subscription[];
  try {
    const stripe = getStripe();
    const list = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 10 });
    subscriptions = list.data;
  } catch (err) {
    // Stripe unreachable or misconfigured. Fall back to what we have rather
    // than failing the whole status request — this path exists to be more
    // generous than KV alone, never less.
    console.error('[stripe] could not re-check subscriptions:', err);
    return { ...stored, recoveredFromStripe: false };
  }

  const live = subscriptions.find((s) => isActiveStatus(s.status));
  if (!live) {
    await kvSet(recheckedKey(userId), true, NO_SUBSCRIPTION_TTL_SECONDS);
    return { ...stored, recoveredFromStripe: false };
  }

  const currentPeriodEnd = live.items.data[0]?.current_period_end;
  const record = {
    status: live.status,
    currentPeriodEnd: currentPeriodEnd ? new Date(currentPeriodEnd * 1000).toISOString() : null,
  };
  await kvSet(subscriptionKey(userId), record);

  return { active: true, currentPeriodEnd: record.currentPeriodEnd, recoveredFromStripe: true };
}

/** The delivery did not come from Stripe, or STRIPE_WEBHOOK_SECRET is wrong.
 *
 * Worth its own type because it is the one webhook failure that retrying can
 * never fix — it is a configuration mistake, and it is also the one the
 * person setting the endpoint up needs to be able to tell apart from "the
 * event arrived fine but something downstream failed". Both used to come back
 * as an indistinguishable 400. */
export class WebhookSignatureError extends Error {}

/** Verifies and applies a Stripe webhook event. Must receive the exact raw
 * request body — Stripe's signature check fails on anything re-serialized
 * from parsed JSON, which is why the calling route disables body parsing. */
export async function handleWebhookEvent(rawBody: Buffer, signature: string): Promise<void> {
  const stripe = getStripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new ConfigError('STRIPE_WEBHOOK_SECRET is not set');

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, secret);
  } catch (err) {
    throw new WebhookSignatureError(err instanceof Error ? err.message : 'signature verification failed');
  }

  switch (event.type) {
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const subscription = event.data.object as Stripe.Subscription;
      const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id;
      const customer = await stripe.customers.retrieve(customerId);
      if (customer.deleted) break;
      const userId = customer.metadata?.supabase_user_id;
      if (!userId) break;

      const currentPeriodEnd = subscription.items.data[0]?.current_period_end;
      await kvSet(subscriptionKey(userId), {
        status: subscription.status,
        currentPeriodEnd: currentPeriodEnd ? new Date(currentPeriodEnd * 1000).toISOString() : null,
      });
      break;
    }
  }
}
