import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import { fetchSubscriptionStatus } from '../lib/subscription';
import { isTrialExpired, trialDaysLeft } from '../lib/trial';
import { iapLogIn, iapLogOut } from '../lib/iap';

interface SubscriptionContextValue {
  /** True while the first status fetch for the current session is in flight. */
  loading: boolean;
  active: boolean;
  trialExpired: boolean;
  trialDaysLeft: number;
  /** Bonus days earned from invite-a-friend, already folded into trialDaysLeft/trialExpired above — exposed separately so Settings can show it. */
  bonusTrialDays: number;
  /** Where the active subscription was bought: 'app_store' for an in-app
   * purchase, null for Stripe (the website) or none at all.
   *
   * Settings needs this because *where it was bought* decides where it can be
   * cancelled, and the platform the app happens to be running on does not. A
   * web subscriber opening the iOS app was being sent to Apple's subscription
   * list, which of course does not contain a Stripe subscription — a dead end
   * that looked like a broken button. */
  store: 'app_store' | null;
  /** Re-fetches status — call after returning from Stripe Checkout. */
  refresh: () => void;
}

const SubscriptionContext = createContext<SubscriptionContextValue | null>(null);

export function SubscriptionProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [active, setActive] = useState(false);
  const [store, setStore] = useState<'app_store' | null>(null);
  const [bonusDays, setBonusDays] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  // iOS: tie App Store purchases to this account (no-op on every other build).
  const userId = session?.user.id ?? null;
  useEffect(() => {
    if (userId) void iapLogIn(userId).catch((err) => console.error('[iap] login failed:', err));
    else void iapLogOut();
  }, [userId]);

  useEffect(() => {
    if (!session) {
      setActive(false);
      setStore(null);
      setBonusDays(0);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchSubscriptionStatus().then((status) => {
      if (cancelled) return;
      setActive(status?.active ?? false);
      setStore(status?.store ?? null);
      setBonusDays(status?.bonusTrialDays ?? 0);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [session, refreshKey]);

  const createdAt = session?.user.created_at;

  return (
    <SubscriptionContext.Provider
      value={{
        loading,
        active,
        trialExpired: createdAt ? isTrialExpired(createdAt, bonusDays) : false,
        trialDaysLeft: createdAt ? trialDaysLeft(createdAt, bonusDays) : 0,
        bonusTrialDays: bonusDays,
        store,
        refresh: () => setRefreshKey((k) => k + 1),
      }}
    >
      {children}
    </SubscriptionContext.Provider>
  );
}

export function useSubscription() {
  const ctx = useContext(SubscriptionContext);
  if (!ctx) throw new Error('useSubscription must be used within SubscriptionProvider');
  return ctx;
}
