import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Bell, Share2 } from 'lucide-react';
import { TabLayout } from '../components/TabLayout';
import { Header } from '../components/Header';
import { RatingStars } from '../components/RatingStars';
import { LanguagePicker } from '../components/LanguagePicker';
import { AddToHomeScreenHint } from '../components/AddToHomeScreenHint';
import { currentNotificationBlock } from '../lib/notificationBlock';
import { eraseEverything, type EraseOutcome } from '../lib/eraseData';
import { hasSensitiveConsent, withdrawSensitiveConsent } from '../lib/consent';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useData } from '../context/DataContext';
import { useBidiText } from '../lib/bidiText';
import { downloadBackup, parseBackupFile, BackupParseError, type RestorableState } from '../lib/backup';
import type { TranslationKey } from '../context/translations';
import {
  enableReminders,
  disableReminders,
  notificationsSupported,
  remindersEnabled,
  REMINDER_OFFSETS,
} from '../lib/reminders';
import { pushEnabled, subscribeToPush, unsubscribeFromPush, syncPushReminders, type SyncablePushEvent } from '../lib/push';
import { submitRatingToServer } from '../lib/ratings';
import { startBillingPortal } from '../lib/subscription';
import { sellsNothingInApp, hidesInAppPurchase } from '../lib/platform';
import { manageSubscriptionRoute } from '../lib/manageSubscription';
import { manageSubscription } from '../lib/iap';
import { isNativeApp } from '../lib/native';
import { referralLinkFor, REFERRAL_BONUS_DAYS } from '../lib/referral';
import { useAuth } from '../context/AuthContext';
import { useSubscription } from '../context/SubscriptionContext';

function toggleBtnStyle(active: boolean): CSSProperties {
  return {
    flex: 1,
    padding: '10px',
    borderRadius: 14,
    border: '1px solid var(--card-border)',
    background: active ? 'linear-gradient(135deg,var(--blue),var(--purple))' : 'transparent',
    color: active ? '#fff' : 'var(--text)',
    fontWeight: 700,
    cursor: 'pointer',
  };
}

export function Settings() {
  const navigate = useNavigate();
  const { t, lang, gender, setGender } = useLanguage();
  const bidi = useBidiText();
  const { theme, setTheme } = useTheme();
  const { children, letters, payments, events, todos, rating, tombstones, submitRating, restoreBackup } = useData();
  const { session, signOut } = useAuth();
  const {
    active: subscriptionActive,
    loading: subscriptionLoading,
    bonusTrialDays,
    store: subscriptionStore,
  } = useSubscription();
  const manageRoute = manageSubscriptionRoute({
    active: subscriptionActive,
    store: subscriptionStore,
    sellsNothingInApp,
  });
  const [referralCopied, setReferralCopied] = useState(false);
  /** Erasure is two taps: the first arms it, the second does it. */
  const [eraseArmed, setEraseArmed] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [eraseOutcome, setEraseOutcome] = useState<EraseOutcome | null>(null);
  const [sensitiveConsent, setSensitiveConsent] = useState(hasSensitiveConsent());

  const [remindersOn, setRemindersOn] = useState(remindersEnabled());
  const [remindersDenied, setRemindersDenied] = useState(false);
  // In the iOS build reminders are scheduled on the device, which works with
  // the app closed just like web push does — so it counts as "push active".
  const [pushActive, setPushActive] = useState(isNativeApp ? remindersEnabled() : pushEnabled());
  const [stars, setStars] = useState(rating?.stars ?? 0);
  const [comment, setComment] = useState(rating?.comment ?? '');
  const [ratingSaved, setRatingSaved] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);
  const [portalError, setPortalError] = useState(false);

  const backupFileInputRef = useRef<HTMLInputElement>(null);
  const [pendingRestore, setPendingRestore] = useState<RestorableState | null>(null);
  const [restoreError, setRestoreError] = useState<TranslationKey | null>(null);
  const [restoreDone, setRestoreDone] = useState(false);

  // Restoring a backup replaces `rating` out from under this component's own
  // once-initialized star/comment state — resync whenever it changes.
  useEffect(() => {
    setStars(rating?.stars ?? 0);
    setComment(rating?.comment ?? '');
  }, [rating]);

  function upcomingSyncEvents(): SyncablePushEvent[] {
    const today = new Date().toISOString().slice(0, 10);
    const dueEvents = events.filter((e) => e.date >= today).map((e) => ({ id: e.id, title: e.title, date: e.date, time: e.time }));
    const dueTodos = todos
      .filter((item) => !item.done && item.dueDate && item.dueDate >= today)
      .map((item) => ({ id: item.id, title: item.title, date: item.dueDate! }));
    return [...dueEvents, ...dueTodos];
  }

  async function handleToggleReminders() {
    if (remindersOn) {
      disableReminders();
      await unsubscribeFromPush();
      setRemindersOn(false);
      setPushActive(false);
      return;
    }
    const granted = await enableReminders();
    setRemindersOn(granted);
    setRemindersDenied(!granted);
    if (!granted) return;

    if (isNativeApp) {
      setPushActive(true);
      return;
    }
    const subscribed = await subscribeToPush();
    setPushActive(subscribed);
    if (subscribed) await syncPushReminders(upcomingSyncEvents(), REMINDER_OFFSETS, lang);
  }

  function handleRate(next: number) {
    setStars(next);
    submitRating(next, comment);
    submitRatingToServer(next, comment, lang);
    setRatingSaved(true);
  }

  function handleCommentBlur() {
    if (stars === 0) return;
    submitRating(stars, comment);
    submitRatingToServer(stars, comment, lang);
    setRatingSaved(true);
  }

  function handleExportBackup() {
    downloadBackup({ children, letters, payments, events, todos, rating, tombstones });
  }

  async function handleBackupFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoreError(null);
    setRestoreDone(false);
    try {
      setPendingRestore(await parseBackupFile(file));
    } catch (err) {
      setRestoreError(err instanceof BackupParseError ? (err.message as TranslationKey) : 'backup_error_read');
    }
  }

  function handleConfirmRestore() {
    if (!pendingRestore) return;
    restoreBackup(pendingRestore);
    setPendingRestore(null);
    setRestoreDone(true);
  }

  async function handleManageSubscription() {
    setPortalLoading(true);
    setPortalError(false);
    const url = await startBillingPortal();
    if (url) {
      window.location.href = url;
      return;
    }
    setPortalError(true);
    setPortalLoading(false);
  }

  async function handleCopyReferralLink() {
    if (!session) return;
    await navigator.clipboard.writeText(referralLinkFor(session.user.id));
    setReferralCopied(true);
    setTimeout(() => setReferralCopied(false), 2000);
  }

  function handleShareReferralLink() {
    if (!session) return;
    const text = `${t('referral_whatsapp_message')} ${referralLinkFor(session.user.id)}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  }

  return (
    <TabLayout>
      <Header />
      <div className="sec">
        <h3>{t('screen_settings')}</h3>
      </div>

      {session?.user.email && (
        <div className="card" style={{ padding: '16px', marginBottom: 12 }}>
          <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 4 }}>{t('auth_signed_in_as')}</p>
          <p style={{ fontSize: 15, fontWeight: 800, marginBottom: 12 }} className="nums">
            {session.user.email}
          </p>
          {/* A way to subscribe before the free week runs out. Without it the
              paywall only appeared once the trial had expired, so App Review
              (on a fresh demo account) could not find the in-app purchase.
              Not on Google Play or Telegram, which may not sell in-app. */}
          {!subscriptionLoading && !subscriptionActive && !hidesInAppPurchase && (
            <button className="scan-btn" style={{ width: '100%', marginBottom: 10 }} onClick={() => navigate('/paywall')}>
              {t('screen_paywall')}
            </button>
          )}
          {/* Which of the three shows is decided by where the subscription was
              bought, not by the device it is read on — see lib/manageSubscription. */}
          {manageRoute === 'app-store' && (
            <button className="scan-btn" style={{ width: '100%', marginBottom: 10 }} onClick={manageSubscription}>
              {t('settings_manage_subscription')}
            </button>
          )}

          {manageRoute === 'billing-portal' && (
            <button
              className="scan-btn"
              style={{ width: '100%', marginBottom: 10 }}
              onClick={handleManageSubscription}
              disabled={portalLoading}
            >
              {portalLoading ? t('settings_manage_subscription_loading') : t('settings_manage_subscription')}
            </button>
          )}

          {/* Plain text and no link: it tells someone how to manage a
              subscription they already have, not a way to buy one. */}
          {manageRoute === 'website-only' && (
            <p style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.6, marginBottom: 10 }}>
              {t('settings_manage_subscription_on_web')}
            </p>
          )}
          {portalError && <p style={{ fontSize: 12.5, color: 'var(--red)', fontWeight: 700, marginBottom: 10 }}>{t('settings_manage_subscription_error')}</p>}
          <button className="scan-btn" style={{ width: '100%' }} onClick={() => signOut()}>
            {t('auth_sign_out')}
          </button>
        </div>
      )}

      {session && (
        <div className="card" style={{ padding: '16px', marginBottom: 12 }}>
          <p style={{ fontSize: 15, fontWeight: 800, marginBottom: 4 }}>{t('referral_title')}</p>
          <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 12 }}>
            {t('referral_subtitle').replace('{days}', String(REFERRAL_BONUS_DAYS))}
          </p>
          {bonusTrialDays > 0 && (
            <p style={{ fontSize: 12.5, color: 'var(--green)', fontWeight: 700, marginBottom: 12 }}>
              {t('referral_bonus_earned').replace('{days}', String(bonusTrialDays))}
            </p>
          )}
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="scan-btn" style={{ flex: 1 }} onClick={handleCopyReferralLink}>
              {referralCopied ? t('referral_copied') : t('referral_copy_link')}
            </button>
            <button className="scan-btn primary" style={{ flex: 1 }} onClick={handleShareReferralLink}>
              <span className="btn-icon-label">
                <Share2 size={16} strokeWidth={2.5} /> {t('referral_share_whatsapp')}
              </span>
            </button>
          </div>
        </div>
      )}

      <div className="card" style={{ padding: '16px' }}>
        <p style={{ fontSize: 15, fontWeight: 800, marginBottom: 12 }}>{t('settings_language')}</p>
        <LanguagePicker block />
      </div>

      {/* Arabic is the only language whose wording changes with this, so the
          card only appears there — asking a German reader a question that
          would change nothing on their screen is just noise. Tapping the
          selected option again clears it, back to the neutral default. */}
      {lang === 'ar' && (
        <div className="card" style={{ padding: '16px', marginTop: 12 }}>
          <p style={{ fontSize: 15, fontWeight: 800, marginBottom: 12 }}>{t('settings_address_title')}</p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={() => setGender(gender === 'm' ? null : 'm')} style={toggleBtnStyle(gender === 'm')}>
              {t('settings_address_m')}
            </button>
            <button onClick={() => setGender(gender === 'f' ? null : 'f')} style={toggleBtnStyle(gender === 'f')}>
              {t('settings_address_f')}
            </button>
          </div>
          <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 10, lineHeight: 1.5 }}>
            {t('settings_address_note')}
          </p>
        </div>
      )}

      <div className="card" style={{ padding: '16px', marginTop: 12 }}>
        <p style={{ fontSize: 15, fontWeight: 800, marginBottom: 12 }}>{t('settings_theme')}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={() => setTheme('light')} style={toggleBtnStyle(theme === 'light')}>
            {t('theme_light')}
          </button>
          <button onClick={() => setTheme('dark')} style={toggleBtnStyle(theme === 'dark')}>
            {t('theme_dark')}
          </button>
        </div>
      </div>

      <div className="sec">
        <h3>{t('reminders_title')}</h3>
      </div>
      <div className="card" style={{ padding: '16px' }}>
        <p style={{ fontSize: 15, fontWeight: 800, marginBottom: 4 }}>{t('reminders_toggle_label')}</p>
        <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 12 }}>{t('reminders_toggle_subtitle')}</p>
        {notificationsSupported() ? (
          <>
            <button onClick={handleToggleReminders} style={{ ...toggleBtnStyle(remindersOn), width: '100%' }}>
              {remindersOn ? t('reminders_on') : t('reminders_off')}
            </button>
            {remindersDenied && <p style={{ fontSize: 12.5, color: 'var(--red)', marginTop: 8 }}>{t('reminders_permission_denied')}</p>}
            {remindersOn && (
              <p
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12.5,
                  color: pushActive ? 'var(--green)' : 'var(--amber)',
                  fontWeight: 700,
                  marginTop: 8,
                }}
              >
                {pushActive && <Bell size={14} strokeWidth={2.5} />}
                {pushActive ? t('reminders_push_active') : t('reminders_push_fallback')}
              </p>
            )}
            {/* States the one timing rather than offering a choice of three:
                two of the old options could not actually be delivered on a
                once-a-day cron (see REMINDER_OFFSETS). */}
            {remindersOn && (
              <p
                style={{
                  fontSize: 12.5,
                  color: 'var(--muted)',
                  fontWeight: 700,
                  marginTop: 14,
                  paddingTop: 14,
                  borderTop: '1px solid var(--card-border)',
                }}
              >
                {t('reminders_timing_note')}
              </p>
            )}
          </>
        ) : /* An iPhone in a Safari tab is not an unsupported device — Apple
               allows web notifications only from the Home Screen, so there is
               something to do rather than nothing to say. See
               lib/notificationBlock. */
        currentNotificationBlock() === 'add-to-home-screen' ? (
          <AddToHomeScreenHint />
        ) : (
          <p style={{ fontSize: 13, color: 'var(--muted)' }}>{t('reminders_unsupported')}</p>
        )}
      </div>

      <div className="sec">
        <h3>{t('rate_title')}</h3>
      </div>
      <div className="card" style={{ padding: '16px' }}>
        <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14 }}>{t('rate_subtitle')}</p>
        <RatingStars value={stars} onChange={handleRate} />
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          onBlur={handleCommentBlur}
          placeholder={t('rate_comment_placeholder')}
          rows={3}
          style={{
            width: '100%',
            marginTop: 14,
            padding: '12px 14px',
            borderRadius: 14,
            border: '1px solid var(--card-border)',
            background: 'var(--card)',
            color: 'var(--text)',
            fontFamily: 'inherit',
            // 16px keeps iOS from zooming the page in on focus; an inline style
            // overrides the stylesheet's floor, so it has to be set here too.
            fontSize: 16,
            resize: 'vertical',
          }}
        />
        {ratingSaved && stars > 0 && (
          <p style={{ fontSize: 13, color: 'var(--green)', fontWeight: 700, marginTop: 8 }}>{t('rate_thanks')}</p>
        )}
      </div>

      <div className="sec">
        <h3>{t('backup_title')}</h3>
      </div>
      <div className="card" style={{ padding: '16px' }}>
        <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14 }}>{t('backup_subtitle')}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="scan-btn" style={{ flex: 1 }} onClick={handleExportBackup}>
            {t('backup_export')}
          </button>
          <button className="scan-btn" style={{ flex: 1 }} onClick={() => backupFileInputRef.current?.click()}>
            {t('backup_import')}
          </button>
        </div>
        <input
          ref={backupFileInputRef}
          type="file"
          accept="application/json"
          style={{ display: 'none' }}
          onChange={handleBackupFileSelected}
        />
        {restoreError && <p style={{ fontSize: 12.5, color: 'var(--red)', marginTop: 8 }}>{t(restoreError)}</p>}
        {restoreDone && <p style={{ fontSize: 12.5, color: 'var(--green)', fontWeight: 700, marginTop: 8 }}>{t('backup_restore_done')}</p>}
        {pendingRestore && (
          <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--card-border)' }}>
            <p style={{ fontSize: 14, fontWeight: 800, marginBottom: 4 }}>{t('backup_confirm_title')}</p>
            <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 12 }}>
              {t('backup_confirm_summary')
                .replace('{children}', String(pendingRestore.children.length))
                .replace('{events}', String(pendingRestore.events.length))}
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="scan-btn" style={{ flex: 1 }} onClick={() => setPendingRestore(null)}>
                {t('cancel')}
              </button>
              <button className="scan-btn primary" style={{ flex: 1 }} onClick={handleConfirmRestore}>
                {t('backup_confirm_restore')}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="sec">
        <h3>{t('section_family')}</h3>
      </div>
      <div className="card" style={{ padding: 8 }}>
        {children.map((c) => (
          <div
            key={c.id}
            onClick={() => navigate(`/child/${c.id}`)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '10px 8px',
              cursor: 'pointer',
              borderBottom: '1px solid var(--card-border)',
            }}
          >
            <span
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                background: c.color,
                color: '#fff',
                fontWeight: 800,
                display: 'grid',
                placeItems: 'center',
                flexShrink: 0,
              }}
            >
              {c.name.slice(0, 1)}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ fontSize: 15, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {bidi(c.name)}
              </p>
              <p style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                {c.type === 'adult' ? t('member_type_adult') : t('member_type_child')}
              </p>
            </div>
          </div>
        ))}
        <div
          onClick={() => navigate('/child/new')}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 8px', cursor: 'pointer', color: 'var(--blue)' }}
        >
          <span
            style={{
              width: 36,
              height: 36,
              borderRadius: '50%',
              border: '2px dashed var(--card-border)',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <Plus size={16} strokeWidth={2.5} />
          </span>
          <p style={{ fontSize: 15, fontWeight: 700 }}>{t('home_add_child')}</p>
        </div>
      </div>


      {/* Art. 9 consent: withdrawing must be as easy as giving it (Art. 7(3)
          GDPR). Giving it happens on the scan screen, where its text is shown
          in full; here it is only ever taken back. */}
      <div className="sec">
        <h3>{t('settings_sensitive_section')}</h3>
      </div>
      <div className="card" style={{ padding: 16 }}>
        <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--muted)', lineHeight: 1.6 }}>
          {t(sensitiveConsent ? 'settings_sensitive_granted' : 'settings_sensitive_not_granted')}
        </p>
        {sensitiveConsent && (
          <button
            className="scan-btn"
            onClick={async () => {
              setSensitiveConsent(false);
              await withdrawSensitiveConsent();
            }}
            style={{ marginTop: 14, width: '100%' }}
          >
            {t('settings_sensitive_withdraw')}
          </button>
        )}
      </div>

      <div className="sec">
        <h3>{t('settings_erase_section')}</h3>
      </div>
      <div className="card" style={{ padding: 16 }}>
        <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--muted)', lineHeight: 1.6 }}>
          {t('settings_erase_body')}
        </p>
        <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)', lineHeight: 1.6, marginTop: 8 }}>
          {t('settings_erase_note')}
        </p>

        {eraseOutcome === 'active-subscription' && (
          <p style={{ fontSize: 14, fontWeight: 700, color: 'var(--red)', marginTop: 12, lineHeight: 1.6 }}>
            {t('settings_erase_blocked')}
          </p>
        )}
        {eraseOutcome === 'failed' && (
          <p style={{ fontSize: 14, fontWeight: 700, color: 'var(--red)', marginTop: 12 }}>
            {t('settings_erase_error')}
          </p>
        )}
        {eraseOutcome === 'data-only' && (
          <p style={{ fontSize: 14, fontWeight: 700, color: 'var(--amber)', marginTop: 12, lineHeight: 1.6 }}>
            {t('settings_erase_partial')}
          </p>
        )}

        {/* Two taps, not a dialog: the second tap is the confirmation, and the
            label changes to say so. Irreversible and one tap away is the
            combination worth avoiding — but a native confirm() is dismissed by
            reflex and reads as a browser alert, not as the app asking. */}
        <button
          className="scan-btn"
          disabled={erasing}
          onClick={async () => {
            if (!eraseArmed) {
              setEraseArmed(true);
              setEraseOutcome(null);
              return;
            }
            setErasing(true);
            const outcome = await eraseEverything();
            setErasing(false);
            setEraseArmed(false);
            setEraseOutcome(outcome);
            // On success the session is gone, so sending them to the root puts
            // them back at the sign-in screen rather than on a settings page
            // for an account that no longer has anything behind it.
            if (outcome === 'done') navigate('/');
          }}
          style={{ marginTop: 14, width: '100%', color: 'var(--red)', borderColor: 'var(--red)' }}
        >
          {erasing ? t('settings_manage_subscription_loading') : eraseArmed ? t('settings_erase_confirm') : t('settings_erase_button')}
        </button>

        {eraseArmed && !erasing && (
          <button
            className="scan-btn"
            onClick={() => setEraseArmed(false)}
            style={{ marginTop: 8, width: '100%' }}
          >
            {t('settings_erase_cancel')}
          </button>
        )}
      </div>

      <div className="sec">
        <h3>{t('settings_legal_section')}</h3>
      </div>
      <div className="card" style={{ padding: 8 }}>
        <div
          onClick={() => navigate('/datenschutz')}
          style={{ display: 'flex', alignItems: 'center', padding: '10px 8px', cursor: 'pointer', borderBottom: '1px solid var(--card-border)' }}
        >
          <p style={{ fontSize: 15, fontWeight: 700, flex: 1 }}>{t('settings_privacy_link')}</p>
        </div>
        <div
          onClick={() => navigate('/agb')}
          style={{ display: 'flex', alignItems: 'center', padding: '10px 8px', cursor: 'pointer', borderBottom: '1px solid var(--card-border)' }}
        >
          <p style={{ fontSize: 15, fontWeight: 700, flex: 1 }}>{t('settings_agb_link')}</p>
        </div>
        <div
          onClick={() => navigate('/impressum')}
          style={{ display: 'flex', alignItems: 'center', padding: '10px 8px', cursor: 'pointer' }}
        >
          <p style={{ fontSize: 15, fontWeight: 700, flex: 1 }}>{t('settings_impressum_link')}</p>
        </div>
      </div>
    </TabLayout>
  );
}
