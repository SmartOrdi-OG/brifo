import type { Lang } from '../context/translations';

/** Texts for the Apple / Google sign-in buttons, in the six app languages.
 * Kept here rather than in the locale tables so the feature is self-contained. */
export const SOCIAL_AUTH_TEXT: Record<Lang, { google: string; apple: string; or: string; error: string }> = {
  ar: { google: 'المتابعة باستخدام Google', apple: 'المتابعة باستخدام Apple', or: 'أو', error: 'تعذّر تسجيل الدخول، حاول مرة أخرى' },
  de: { google: 'Weiter mit Google', apple: 'Weiter mit Apple', or: 'oder', error: 'Anmeldung hat nicht geklappt – bitte erneut versuchen' },
  tr: { google: 'Google ile devam et', apple: 'Apple ile devam et', or: 'veya', error: 'Giriş yapılamadı, lütfen tekrar dene' },
  fa: { google: 'ادامه با Google', apple: 'ادامه با Apple', or: 'یا', error: 'ورود انجام نشد، دوباره تلاش کن' },
  en: { google: 'Continue with Google', apple: 'Continue with Apple', or: 'or', error: "Sign-in didn't work – please try again" },
  uk: { google: 'Продовжити з Google', apple: 'Продовжити з Apple', or: 'або', error: 'Не вдалося увійти, спробуйте ще раз' },
};
