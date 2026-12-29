import { useState, type CSSProperties, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { isRtlLang } from '../context/translations';
import { isolateBidiRuns } from '../lib/bidiText';
import { LanguagePicker } from './LanguagePicker';
import { BrifoWordmark } from './BrifoWordmark';
import { SocialSignIn } from './SocialSignIn';
import { isNativeIos } from '../lib/native';
import type { TranslationKey } from '../context/translations';
import './AuthGate.css';

type ErrorKind = 'missing' | 'failed' | 'code' | 'password' | 'password_missing' | 'mismatch' | 'too_short';

const inputStyle: CSSProperties = {
  padding: '12px 16px',
  borderRadius: 14,
  border: '1px solid var(--card-border)',
  background: 'var(--card)',
  color: 'var(--text)',
  // 16px, not smaller: below that iOS zooms the page in when the field takes
  // focus and leaves it zoomed. Inline styles beat the stylesheet's floor, so
  // this one has to carry the same number itself.
  fontSize: 16,
  textAlign: 'center',
};

const codeInputStyle: CSSProperties = {
  ...inputStyle,
  fontSize: 20,
  letterSpacing: 4,
};

const buttonStyle: CSSProperties = {
  padding: '14px 32px',
  borderRadius: 16,
  border: 'none',
  background: 'linear-gradient(135deg,var(--blue),var(--purple))',
  color: '#fff',
  fontWeight: 800,
  fontSize: 15,
  cursor: 'pointer',
};

const linkStyle: CSSProperties = {
  background: 'none',
  border: 'none',
  color: 'var(--blue)',
  fontSize: 13,
  fontWeight: 700,
  cursor: 'pointer',
};

const formStyle: CSSProperties = {
  width: '100%',
  maxWidth: 320,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const ERROR_MESSAGE_KEY: Record<ErrorKind, TranslationKey> = {
  missing: 'auth_email_required',
  failed: 'auth_error',
  code: 'auth_code_invalid',
  password: 'auth_password_error',
  password_missing: 'auth_password_required',
  mismatch: 'auth_password_mismatch',
  too_short: 'auth_password_too_short',
};

function PasswordField({
  name,
  autoComplete,
  placeholder,
}: {
  name: string;
  autoComplete: string;
  placeholder: string;
}) {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);

  return (
    <div style={{ position: 'relative' }}>
      <input
        type={visible ? 'text' : 'password'}
        name={name}
        autoComplete={autoComplete}
        placeholder={placeholder}
        dir="ltr"
        className="auth-input"
        style={{ ...inputStyle, width: '100%', boxSizing: 'border-box', paddingInlineEnd: 44 }}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={t(visible ? 'auth_hide_password' : 'auth_show_password')}
        style={{
          position: 'absolute',
          insetInlineEnd: 12,
          top: '50%',
          transform: 'translateY(-50%)',
          background: 'none',
          border: 'none',
          color: 'var(--muted)',
          cursor: 'pointer',
          padding: 0,
          display: 'grid',
          placeItems: 'center',
        }}
      >
        {visible ? <EyeOff size={18} strokeWidth={2} /> : <Eye size={18} strokeWidth={2} />}
      </button>
    </div>
  );
}

export function AuthGate() {
  const { t, lang } = useLanguage();
  const {
    passwordPromptPending,
    signInWithEmail,
    verifyEmailCode,
    signInWithPassword,
    setPassword,
    skipPasswordPrompt,
    configured,
  } = useAuth();

  const [mode, setMode] = useState<'password' | 'code'>('password');
  const [lastEmail, setLastEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<{ kind: ErrorKind; detail?: string } | null>(null);
  const [loading, setLoading] = useState(false);

  async function handlePasswordLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    // Reads straight from the form instead of trusting React state — iOS
    // Safari's autofill can update an input's DOM value without firing a
    // React change event.
    const form = new FormData(e.currentTarget);
    const emailValue = typeof form.get('email') === 'string' ? (form.get('email') as string).trim() : '';
    const passwordValue = typeof form.get('password') === 'string' ? (form.get('password') as string) : '';
    setLastEmail(emailValue);
    if (!emailValue) {
      setError({ kind: 'missing' });
      return;
    }
    if (!passwordValue) {
      setError({ kind: 'password_missing' });
      return;
    }
    setLoading(true);
    setError(null);
    const { error } = await signInWithPassword(emailValue, passwordValue);
    setLoading(false);
    if (error) {
      setError({ kind: 'password', detail: error });
    }
    // On success, the session updates via onAuthStateChange and App re-renders past this gate.
  }

  async function handleSendCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    const typed = new FormData(e.currentTarget).get('email');
    const emailValue = typeof typed === 'string' ? typed.trim() : '';
    setLastEmail(emailValue);
    if (!emailValue) {
      setError({ kind: 'missing' });
      return;
    }
    setLoading(true);
    setError(null);
    const { error } = await signInWithEmail(emailValue);
    setLoading(false);
    if (error) {
      setError({ kind: 'failed', detail: error });
      return;
    }
    setSentTo(emailValue);
  }

  async function handleVerifyCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading || !sentTo) return;
    const typed = new FormData(e.currentTarget).get('code');
    const codeValue = typeof typed === 'string' ? typed.trim() : '';
    if (!codeValue) {
      setError({ kind: 'missing' });
      return;
    }
    setLoading(true);
    setError(null);
    const { error } = await verifyEmailCode(sentTo, codeValue);
    setLoading(false);
    if (error) {
      setError({ kind: 'code', detail: error });
    }
    // On success, passwordPromptPending flips on and this component re-renders
    // into the "set a password" step below, without ever unmounting.
  }

  async function handleSetPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    const form = new FormData(e.currentTarget);
    const passwordValue = typeof form.get('password') === 'string' ? (form.get('password') as string) : '';
    const confirmValue = typeof form.get('confirm') === 'string' ? (form.get('confirm') as string) : '';
    if (!passwordValue || !confirmValue) {
      setError({ kind: 'password_missing' });
      return;
    }
    if (passwordValue.length < 6) {
      setError({ kind: 'too_short' });
      return;
    }
    if (passwordValue !== confirmValue) {
      setError({ kind: 'mismatch' });
      return;
    }
    setLoading(true);
    setError(null);
    const { error } = await setPassword(passwordValue);
    setLoading(false);
    if (error) {
      setError({ kind: 'failed', detail: error });
    }
    // On success, passwordPromptPending flips off and App renders past this gate.
  }

  const tx = (key: 'auth_tagline' | 'auth_price_line' | 'auth_price_line_ios') =>
    isRtlLang(lang) ? isolateBidiRuns(t(key)) : t(key);

  return (
    <div className="app auth-shell">
      <div className="auth-hero">
        {/* The full lockup rather than the icon above a heading: this is the
            first screen anyone sees, and the mark and the name belong
            together here. It carries its own aria-label, so the <h1> is the
            same words twice to a screen reader — hence sr-only on the
            heading, which keeps the page's one top-level heading without
            saying "Brifo" out loud twice. */}
        <BrifoWordmark tone="reversed" height={54} className="auth-logo" />
        <h1 className="auth-title sr-only">Brifo</h1>
        {/* What the app does comes before what it costs: pricing used to be the
            loudest thing on the page, above any explanation of the product. */}
        <p className="auth-tagline">{tx('auth_tagline')}</p>
      </div>

      <div className="auth-panel">
        <div className="auth-card">

      {!configured ? (
        <p style={{ color: 'var(--muted)', fontSize: 14, maxWidth: 320 }}>{t('auth_not_configured')}</p>
      ) : passwordPromptPending ? (
        <form key="set-password-step" onSubmit={handleSetPassword} noValidate style={formStyle}>
          <h2 style={{ fontSize: 16, fontWeight: 800 }}>{t('auth_set_password_title')}</h2>
          <p style={{ color: 'var(--muted)', fontSize: 14 }}>{t('auth_set_password_subtitle')}</p>
          <PasswordField name="password" autoComplete="new-password" placeholder={t('auth_password_placeholder')} />
          <PasswordField name="confirm" autoComplete="new-password" placeholder={t('auth_password_confirm_placeholder')} />
          {error && (
            <p style={{ color: 'var(--red)', fontSize: 12.5 }}>
              {t(ERROR_MESSAGE_KEY[error.kind])}
              {error.detail ? ` (${error.detail})` : ''}
            </p>
          )}
          <button type="submit" disabled={loading} style={buttonStyle}>
            {t('auth_set_password_button')}
          </button>
          <button
            type="button"
            onClick={() => {
              skipPasswordPrompt();
              setError(null);
            }}
            style={linkStyle}
          >
            {t('auth_skip_password')}
          </button>
        </form>
      ) : mode === 'code' ? (
        sentTo ? (
          <form key="code-step" onSubmit={handleVerifyCode} noValidate style={formStyle}>
            <p style={{ color: 'var(--muted)', fontSize: 14 }}>{t('auth_enter_code').replace('{email}', sentTo)}</p>
            <input
              type="text"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder={t('auth_code_placeholder')}
              dir="ltr"
              className="auth-input"
              style={codeInputStyle}
            />
            {error && (
              <p style={{ color: 'var(--red)', fontSize: 12.5 }}>
                {t(error.kind === 'missing' ? 'auth_code_required' : ERROR_MESSAGE_KEY[error.kind])}
                {error.detail ? ` (${error.detail})` : ''}
              </p>
            )}
            <button type="submit" disabled={loading} style={buttonStyle}>
              {t('auth_verify_code')}
            </button>
            {/* A Yahoo user reported never getting her code. The send log said
                delivered — Yahoo had accepted it and filed it under Spam, which
                a young sending domain should expect. Nothing on this screen
                suggested looking there, and someone who cannot find the code
                cannot get into the app at all: this is the first wall a new
                user meets, and the ones who do not get past it leave without
                saying so. */}
            <p style={{ color: 'var(--muted)', fontSize: 12.5, lineHeight: 1.5, textAlign: 'center' }}>
              {t('auth_code_spam_hint')}
            </p>
            <button
              type="button"
              onClick={() => {
                setSentTo(null);
                setError(null);
              }}
              style={linkStyle}
            >
              {t('auth_use_different_email')}
            </button>
          </form>
        ) : (
          <form key="email-code-step" onSubmit={handleSendCode} noValidate style={formStyle}>
            <SocialSignIn />
            <p style={{ color: 'var(--muted)', fontSize: 14 }}>{t('auth_intro')}</p>
            <input
              type="email"
              name="email"
              autoComplete="email"
              defaultValue={lastEmail}
              placeholder={t('auth_email_placeholder')}
              dir="ltr"
              className="auth-input"
              style={inputStyle}
            />
            {error && (
              <p style={{ color: 'var(--red)', fontSize: 12.5 }}>
                {t(error.kind === 'missing' ? 'auth_email_required' : 'auth_error')}
                {error.detail ? ` (${error.detail})` : ''}
              </p>
            )}
            <button type="submit" disabled={loading} style={buttonStyle}>
              {t('auth_send_link')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('password');
                setError(null);
              }}
              style={linkStyle}
            >
              {t('auth_back_to_password_link')}
            </button>
          </form>
        )
      ) : (
        <form key="password-step" onSubmit={handlePasswordLogin} noValidate style={formStyle}>
          <SocialSignIn />
          <p style={{ color: 'var(--muted)', fontSize: 14 }}>{t('auth_intro_password')}</p>
          <input
            type="email"
            name="email"
            autoComplete="email"
            defaultValue={lastEmail}
            placeholder={t('auth_email_placeholder')}
            dir="ltr"
            className="auth-input"
            style={inputStyle}
          />
          <PasswordField name="password" autoComplete="current-password" placeholder={t('auth_password_placeholder')} />
          {error && (
            <p style={{ color: 'var(--red)', fontSize: 12.5 }}>
              {t(ERROR_MESSAGE_KEY[error.kind])}
              {error.detail ? ` (${error.detail})` : ''}
            </p>
          )}
          <button type="submit" disabled={loading} style={buttonStyle}>
            {t('auth_login_password_button')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('code');
              setError(null);
            }}
            style={linkStyle}
          >
            {t('auth_use_code_link')}
          </button>
        </form>
      )}
        </div>

        {/* Under the form, not above it: what it costs used to be the first
            thing on the page after the hero, before anything explained what
            the app is or asked for an email. */}
        {/* iOS: no euro figure here. The App Store sets the price per country and
            shows it on the subscription screen; a fixed number here could
            contradict it, which App Review treats as misleading. */}
        {configured ? <p className="auth-price">{tx(isNativeIos ? 'auth_price_line_ios' : 'auth_price_line')}</p> : null}

        {/* In the flow beneath the card rather than pinned to the bottom of
            the screen. Pinned, it left ~90px of empty background between the
            form and a control floating alone in a corner, which reads as a
            mistake rather than a layout — but it has to stay visible for the
            people who cannot read the default language, so it is here and not
            behind a menu. */}
        <div className="auth-lang-row">
          <LanguagePicker />
        </div>
      </div>
    </div>
  );
}
