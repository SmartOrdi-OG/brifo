import { useState, type CSSProperties } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { SOCIAL_AUTH_TEXT } from '../lib/socialAuthStrings';
import { showsAppleSignIn, showsGoogleSignIn, signInWithApple, signInWithGoogle } from '../lib/socialAuth';

const base: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 10,
  padding: '13px 16px',
  borderRadius: 14,
  fontWeight: 700,
  fontSize: 15,
  cursor: 'pointer',
};

// Apple's own look for the button (black, white logo), as its guidelines ask.
const appleStyle: CSSProperties = { ...base, background: '#000', color: '#fff', border: '1px solid #000' };
// Google's: white with the four-colour "G".
const googleStyle: CSSProperties = { ...base, background: '#fff', color: '#1f1f1f', border: '1px solid #dadce0' };

function AppleLogo() {
  return (
    <svg width="17" height="20" viewBox="0 0 814 1000" aria-hidden="true" fill="currentColor">
      <path d="M788 341c-6 4-108 62-108 190 0 148 130 200 134 202-1 3-21 72-69 142-43 62-88 124-156 124s-86-40-165-40c-77 0-104 41-166 41s-106-57-156-127C45 791 0 666 0 548c0-190 124-291 245-291 65 0 119 43 160 43 39 0 99-45 173-45 28 0 129 3 196 86zM554 159c31-37 53-88 53-139 0-7-1-14-2-20-50 2-110 34-146 76-28 32-55 83-55 135 0 8 1 16 2 18 3 1 9 2 14 2 45 0 101-30 134-72z" />
    </svg>
  );
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** "Continue with Apple / Google" above the email form. Renders nothing where
 * neither applies (the Telegram Mini App). On success the session arrives
 * through onAuthStateChange and the gate re-renders past itself. */
export function SocialSignIn() {
  const { lang } = useLanguage();
  const text = SOCIAL_AUTH_TEXT[lang];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  if (!showsAppleSignIn && !showsGoogleSignIn) return null;

  async function run(fn: () => Promise<{ error: string | null }>) {
    if (busy) return;
    setBusy(true);
    setError(false);
    const { error: failure } = await fn();
    if (failure) {
      console.error('[auth] social sign-in failed:', failure);
      setError(true);
    }
    setBusy(false);
  }

  return (
    <div style={{ width: '100%', maxWidth: 320, display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 6 }}>
      {showsAppleSignIn && (
        <button type="button" disabled={busy} onClick={() => run(signInWithApple)} style={appleStyle}>
          <AppleLogo />
          {text.apple}
        </button>
      )}
      {showsGoogleSignIn && (
        <button type="button" disabled={busy} onClick={() => run(signInWithGoogle)} style={googleStyle}>
          <GoogleLogo />
          {text.google}
        </button>
      )}
      {error && <p style={{ color: 'var(--red)', fontSize: 12.5 }}>{text.error}</p>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--muted)', fontSize: 12.5, marginTop: 4 }}>
        <span style={{ flex: 1, height: 1, background: 'var(--card-border)' }} />
        {text.or}
        <span style={{ flex: 1, height: 1, background: 'var(--card-border)' }} />
      </div>
    </div>
  );
}
