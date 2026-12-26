/** Where an active subscription can be cancelled.
 *
 * The rule that matters: this follows where the subscription was *bought*,
 * never the device it is being read on. Those two look the same until someone
 * subscribes on the website and then opens the iOS app — and the screen used
 * to branch on the platform, so it sent them to Apple's subscription list,
 * which of course holds no Stripe subscription. The button worked; it led to a
 * dead end with nothing to cancel, which is indistinguishable from a broken
 * button and was reported as one.
 */

export type ManageSubscriptionRoute =
  /** Apple's subscription settings — an in-app purchase, from any device. */
  | 'app-store'
  /** Stripe's billing portal. */
  | 'billing-portal'
  /** Bought on the website, read in the iOS build, which may not open Stripe:
   * say where it lives instead of offering a button that cannot go there. */
  | 'website-only'
  /** Nothing to manage. */
  | 'none';

export function manageSubscriptionRoute(subscription: {
  active: boolean;
  store: 'app_store' | null;
  /** True only in the iOS App Store build (see lib/platform). */
  sellsNothingInApp: boolean;
}): ManageSubscriptionRoute {
  if (!subscription.active) return 'none';
  // Checked before the platform, deliberately: an App Store subscription is
  // managed by Apple whether the person is holding the phone they bought it
  // on, a different phone, or a laptop.
  if (subscription.store === 'app_store') return 'app-store';
  return subscription.sellsNothingInApp ? 'website-only' : 'billing-portal';
}
