/** Where an active subscription can be cancelled.
 *
 * Reported as "I pressed Manage subscription and it didn't take me anywhere I
 * could change it". The button had worked: it opened Apple's subscription
 * list. The subscription was not in it, because it had been bought on the
 * website through Stripe — and the screen chose its destination by looking at
 * the device rather than at where the money actually goes.
 *
 * The case that broke is the one no single-platform test would cover: a web
 * subscriber holding an iPhone. Every test here is about keeping those two
 * questions apart.
 */
import { describe, it, expect } from 'vitest';
import { manageSubscriptionRoute } from '../src/lib/manageSubscription';

describe('an App Store subscription', () => {
  it('is managed by Apple on the device it was bought on', () => {
    expect(manageSubscriptionRoute({ active: true, store: 'app_store', sellsNothingInApp: true })).toBe('app-store');
  });

  it('is still managed by Apple when opened on the website', () => {
    // The same account on a laptop. Apple holds the billing either way, so
    // offering Stripe's portal here would be a second dead end, pointing the
    // other way.
    expect(manageSubscriptionRoute({ active: true, store: 'app_store', sellsNothingInApp: false })).toBe('app-store');
  });
});

describe('a subscription bought on the website', () => {
  it('opens Stripe’s portal on the web', () => {
    expect(manageSubscriptionRoute({ active: true, store: null, sellsNothingInApp: false })).toBe('billing-portal');
  });

  it('is not sent to Apple when the same person opens the iOS app', () => {
    // The reported bug, in one line: this used to return the App Store, which
    // does not list it.
    expect(manageSubscriptionRoute({ active: true, store: null, sellsNothingInApp: true })).toBe('website-only');
  });
});

describe('no subscription', () => {
  it('offers nothing to manage, on either platform', () => {
    for (const sellsNothingInApp of [true, false]) {
      expect(manageSubscriptionRoute({ active: false, store: null, sellsNothingInApp })).toBe('none');
      // An expired App Store subscription is still nothing to cancel.
      expect(manageSubscriptionRoute({ active: false, store: 'app_store', sellsNothingInApp })).toBe('none');
    }
  });
});
