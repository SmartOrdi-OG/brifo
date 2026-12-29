import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { SignInWithApple } from '@capacitor-community/apple-sign-in';
import { supabase } from './supabaseClient';
import { isNativeIos } from './native';
import { isTelegramMiniApp } from './telegramWebApp';
import { clearStashedReferralCode, getStashedReferralCode } from './referral';
import { redeemReferral } from './subscription';

/** Where Google sends the iOS app back to after sign-in. The scheme is
 * registered in Info.plist by scripts/ios-setup.mjs, and the full URL must be
 * on Supabase's Redirect URLs allow list (Authentication → URL Configuration). */
export const NATIVE_AUTH_CALLBACK = 'com.mybrifo.app://auth/callback';

/** Google everywhere except the Telegram Mini App: Google refuses sign-in
 * inside embedded webviews ("disallowed_useragent"). The Android TWA runs in
 * Chrome, so it works there. */
export const showsGoogleSignIn = !isTelegramMiniApp;

/** Apple only in the iOS app — the native sheet needs no extra setup there,
 * while the web flow would need a Services ID and a key that expires every
 * six months. App Review asks for it next to Google (Guideline 4.8). */
export const showsAppleSignIn = isNativeIos;

export type SocialResult = { error: string | null };

function randomNonce(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function isCancel(err: unknown): boolean {
  const text = `${(err as { code?: unknown })?.code ?? ''} ${(err as { message?: unknown })?.message ?? err}`;
  return /1001|cancel/i.test(text);
}

/** Native "Sign in with Apple" sheet → Apple ID token → Supabase session.
 * Apple gets the hashed nonce, Supabase the raw one, so it can check the
 * token was issued for this very request. */
export async function signInWithApple(): Promise<SocialResult> {
  if (!supabase) return { error: 'not configured' };
  const rawNonce = randomNonce();
  try {
    const { response } = await SignInWithApple.authorize({
      clientId: 'com.mybrifo.app',
      redirectURI: 'https://mybrifo.com',
      scopes: 'email name',
      nonce: await sha256Hex(rawNonce),
    });
    const { error } = await supabase.auth.signInWithIdToken({
      provider: 'apple',
      token: response.identityToken,
      nonce: rawNonce,
    });
    if (error) return { error: error.message };
    // Apple hands over the name only on the very first sign-in, and never
    // inside the token, so it is kept now or not at all.
    const fullName = [response.givenName, response.familyName].filter(Boolean).join(' ').trim();
    if (fullName) await supabase.auth.updateUser({ data: { full_name: fullName } });
    return { error: null };
  } catch (err) {
    if (isCancel(err)) return { error: null };
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** Google through Supabase's OAuth flow. On the web (and in the Android TWA)
 * the page navigates to Google and comes back to mybrifo.com. In the iOS app
 * it opens in Safari's sheet — Google does not allow its sign-in page inside
 * the app's own webview — and returns through NATIVE_AUTH_CALLBACK. */
export async function signInWithGoogle(): Promise<SocialResult> {
  if (!supabase) return { error: 'not configured' };
  if (isNativeIos) {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: NATIVE_AUTH_CALLBACK, skipBrowserRedirect: true },
    });
    if (error || !data?.url) return { error: error?.message ?? 'no url' };
    await Browser.open({ url: data.url, presentationStyle: 'popover' });
    return { error: null };
  }
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  });
  return { error: error?.message ?? null };
}

/** Finishes a Google sign-in in the iOS app: Safari hands the callback URL to
 * the app, which turns it into a session. Handles both shapes Supabase can
 * return — tokens in the fragment (implicit flow) or a `code` (PKCE). Called
 * once from main.tsx; a no-op everywhere but the iOS app. */
export function installNativeAuthCallback(): void {
  if (!isNativeIos || !supabase) return;
  const client = supabase;
  void App.addListener('appUrlOpen', async ({ url }) => {
    if (!url.startsWith(NATIVE_AUTH_CALLBACK)) return;
    try {
      const parsed = new URL(url);
      const fragment = new URLSearchParams(parsed.hash.replace(/^#/, ''));
      const accessToken = fragment.get('access_token');
      const refreshToken = fragment.get('refresh_token');
      const code = parsed.searchParams.get('code');
      if (accessToken && refreshToken) {
        await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
      } else if (code) {
        await client.auth.exchangeCodeForSession(code);
      }
    } catch (err) {
      console.error('[auth] Google callback failed:', err);
    } finally {
      void Browser.close().catch(() => {});
    }
  });
}

/** A friend's invite link is normally redeemed when a new account confirms
 * its email code. Apple and Google sign-ins never pass that step, so a
 * brand-new account made through them redeems it here instead (same
 * five-minute "just created" window as the email path). Called once from
 * main.tsx. */
export function installSocialReferralRedeem(): void {
  if (!supabase) return;
  supabase.auth.onAuthStateChange((event, session) => {
    const user = session?.user;
    const provider = user?.app_metadata?.provider;
    if (event !== 'SIGNED_IN' || !user || (provider !== 'apple' && provider !== 'google')) return;
    const referrerId = getStashedReferralCode();
    if (!referrerId) return;
    const isNewAccount = Date.now() - new Date(user.created_at).getTime() < 5 * 60 * 1000;
    // Deferred: Supabase warns against awaiting other auth calls inside this callback.
    setTimeout(() => {
      void (async () => {
        if (isNewAccount) await redeemReferral(referrerId);
        clearStashedReferralCode();
      })();
    }, 0);
  });
}
