import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarX2, CalendarPlus, ChevronLeft, ChevronRight, Pencil, PenLine, Plus, Trash2 } from 'lucide-react';
import { TabLayout } from '../components/TabLayout';
import { Header } from '../components/Header';
import { GuideTipCard } from '../components/GuideTip';
import { RowMenu } from '../components/RowMenu';
import { downloadIcsEvent } from '../lib/ics';
import { prefillFromEvent } from '../lib/replyPrefill';
import { EVENT_FORM_TEXT, initialLocation, missingEventFields, type RequiredEventField } from '../lib/eventForm';
import { useLanguage } from '../context/LanguageContext';
import { useData } from '../context/DataContext';
import { ALL_CHILDREN, type CalendarEvent } from '../types/data';
import { useBidiText } from '../lib/bidiText';
import { colorsForChildId, dotBackground } from '../lib/childColors';
import type { TranslationKey } from '../context/translations';
import './Calendar.css';

const SOURCE_LABEL_KEY = {
  letter: 'calendar_source_letter',
  payment: 'calendar_source_payment',
  manual: 'calendar_source_manual',
} as const;

const WEEKDAY_KEYS: TranslationKey[] = [
  'weekday_mon',
  'weekday_tue',
  'weekday_wed',
  'weekday_thu',
  'weekday_fri',
  'weekday_sat',
  'weekday_sun',
];

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Monday of the week containing `d`. */
function startOfWeek(d: Date): Date {
  const copy = new Date(d);
  const day = copy.getDay(); // 0 = Sunday .. 6 = Saturday
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function addDays(d: Date, n: number): Date {
  const copy = new Date(d);
  copy.setDate(copy.getDate() + n);
  return copy;
}

/** 0 = Monday .. 6 = Sunday, to match WEEKDAY_KEYS order. */
function weekdayIndex(d: Date): number {
  return (d.getDay() + 6) % 7;
}

/** Untimed (all-day) events sort before timed ones, then earliest first. */
function compareByTime(a: CalendarEvent, b: CalendarEvent): number {
  if (!a.time && !b.time) return a.title.localeCompare(b.title);
  if (!a.time) return -1;
  if (!b.time) return 1;
  return a.time.localeCompare(b.time);
}

export function Calendar() {
  const navigate = useNavigate();
  const { t, dir, lang } = useLanguage();
  const formText = EVENT_FORM_TEXT[lang];
  const bidi = useBidiText();
  const { children, events, addManualEvent, updateEvent, deleteEvent } = useData();

  const [viewMode, setViewMode] = useState<'list' | 'week' | 'day'>('list');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [provider, setProvider] = useState('');
  const [location, setLocation] = useState('');
  const [reason, setReason] = useState('');
  const [childId, setChildId] = useState<string>(ALL_CHILDREN);
  // Required fields still empty after the last Save tap; empty until the
  // first attempt so a fresh form does not open covered in red.
  const [missing, setMissing] = useState<RequiredEventField[]>([]);

  const now = new Date();
  const today = toIsoDate(now);
  const [weekStart, setWeekStart] = useState<Date>(() => startOfWeek(now));
  const [dayCursor, setDayCursor] = useState<Date>(now);

  const upcoming = events
    .filter((e) => e.date >= today)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || compareByTime(a, b));
  const expired = events
    .filter((e) => e.date < today)
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || compareByTime(a, b));

  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  function childFor(id: string) {
    return children.find((c) => c.id === id);
  }

  function eventDescription(e: CalendarEvent): string | undefined {
    const lines = [
      e.provider && `${t('calendar_event_provider_label')}: ${e.provider}`,
      e.location && `${t('calendar_event_location_label')}: ${e.location}`,
      e.reason && `${t('calendar_event_reason_label')}: ${e.reason}`,
    ].filter(Boolean);
    return lines.length > 0 ? lines.join('\n') : undefined;
  }

  function renderRow(e: CalendarEvent, showDate = true) {
    const child = childFor(e.childId);
    const showMeta = showDate || e.time;
    return (
      <div className="card calendar-row" key={e.id}>
        <div className="calendar-row-main">
          <span className="calendar-dot" style={{ background: dotBackground(colorsForChildId(e.childId, children)) }} />
          <div className="calendar-info">
            <h4>{bidi(e.title)}</h4>
            <p>
              {showMeta && (
                <>
                  <span className="nums">
                    {showDate ? e.date : ''}
                    {showDate && e.time ? ' ' : ''}
                    {e.time ?? ''}
                  </span>{' '}
                  ·{' '}
                </>
              )}
              {bidi(
                child ? (child.schoolClass ? `${child.name} (${child.schoolClass})` : child.name) : t('assign_all_children'),
              )}
            </p>
            {e.provider && (
              <p className="calendar-detail">
                {t('calendar_event_provider_label')}: {bidi(e.provider)}
              </p>
            )}
            {e.location && (
              <p className="calendar-detail">
                {t('calendar_event_location_label')}: {bidi(e.location)}
              </p>
            )}
            {e.reason && (
              <p className="calendar-detail">
                {t('calendar_event_reason_label')}: {bidi(e.reason)}
              </p>
            )}
          </div>
        </div>
        <div className="calendar-row-actions">
          <span className="calendar-source">{t(SOURCE_LABEL_KEY[e.source])}</span>
          <RowMenu
            items={[
              {
                key: 'ics',
                label: t('add_to_calendar'),
                icon: <CalendarPlus size={16} strokeWidth={2} />,
                onSelect: () =>
                  downloadIcsEvent({ title: e.title, date: e.date, time: e.time, description: eventDescription(e) }),
              },
              {
                key: 'edit',
                label: t('calendar_edit_event'),
                icon: <Pencil size={16} strokeWidth={2} />,
                onSelect: () => startEdit(e),
              },
              {
                key: 'reply',
                label: t('event_action_reply'),
                icon: <PenLine size={16} strokeWidth={2} />,
                onSelect: () => navigate('/reply', { state: { prefill: prefillFromEvent(e, child?.name) } }),
              },
              {
                key: 'delete',
                label: t('calendar_delete_event'),
                icon: <Trash2 size={16} strokeWidth={2} />,
                onSelect: () => deleteEvent(e.id),
                danger: true,
              },
            ]}
            label={t('event_actions')}
          />
        </div>
      </div>
    );
  }

  function startEdit(e: CalendarEvent) {
    setEditingId(e.id);
    setTitle(e.title);
    setDate(e.date);
    setTime(e.time ?? '');
    setProvider(e.provider ?? '');
    setLocation(initialLocation(e));
    setReason(e.reason ?? '');
    setChildId(e.childId);
    setMissing([]);
    setShowForm(true);
  }

  function resetForm() {
    setEditingId(null);
    setTitle('');
    setDate('');
    setTime('');
    setProvider('');
    setLocation('');
    setReason('');
    setChildId(ALL_CHILDREN);
    setMissing([]);
    setShowForm(false);
  }

  function openFormForDate(iso: string) {
    setEditingId(null);
    setTitle('');
    setDate(iso);
    setTime('');
    setProvider('');
    setLocation('');
    setReason('');
    setChildId(ALL_CHILDREN);
    setMissing([]);
    setShowForm(true);
  }

  function isMissing(field: RequiredEventField): boolean {
    return missing.includes(field);
  }

  /** Red outline on a required field that was empty at the last Save tap —
   * and only until it has something in it again. */
  function fieldClass(field: RequiredEventField): string | undefined {
    if (!isMissing(field)) return undefined;
    const value = { title, date, time, location }[field];
    return value.trim() ? undefined : 'field-missing';
  }

  function submit() {
    const stillMissing = missingEventFields({ title, date, time, location });
    if (stillMissing.length > 0) {
      setMissing(stillMissing);
      return;
    }
    const details = {
      time: time || undefined,
      // No longer asked for on this form; an older event keeps the value it had.
      provider: provider.trim() || undefined,
      location: location.trim() || undefined,
      reason: reason.trim() || undefined,
    };
    if (editingId) {
      updateEvent(editingId, { childId, title: title.trim(), date, ...details });
    } else {
      addManualEvent(childId, title.trim(), date, details);
    }
    resetForm();
  }

  function goPrevWeek() {
    setWeekStart((prev) => addDays(prev, -7));
  }

  function goNextWeek() {
    setWeekStart((prev) => addDays(prev, 7));
  }

  function goCurrentWeek() {
    setWeekStart(startOfWeek(new Date()));
  }

  function goPrevDay() {
    setDayCursor((prev) => addDays(prev, -1));
  }

  function goNextDay() {
    setDayCursor((prev) => addDays(prev, 1));
  }

  function goToday() {
    setDayCursor(new Date());
  }

  const PrevIcon = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const NextIcon = dir === 'rtl' ? ChevronLeft : ChevronRight;

  return (
    <TabLayout>
      <Header />
      <div className="sec">
        <h3>{t('screen_calendar')}</h3>
        <a onClick={() => (showForm ? resetForm() : setShowForm(true))}>{t('calendar_add_event')}</a>
      </div>

      <div className="calendar-view-toggle">
        <button className={viewMode === 'list' ? 'active' : ''} onClick={() => setViewMode('list')}>
          {t('calendar_view_list')}
        </button>
        <button className={viewMode === 'week' ? 'active' : ''} onClick={() => setViewMode('week')}>
          {t('calendar_view_week')}
        </button>
        <button className={viewMode === 'day' ? 'active' : ''} onClick={() => setViewMode('day')}>
          {t('calendar_view_day')}
        </button>
      </div>

      {showForm && (
        <div className="card event-form">
          <div className="field">
            <label>{t('calendar_event_title_label')} *</label>
            {/* No example placeholders on this form: the labels above already
                say what each field is, and worked examples here meant shipping
                a plausible doctor's name and address to every user. */}
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={fieldClass('title')}
              aria-invalid={isMissing('title')}
              required
            />
          </div>
          <div className="field">
            <label>{t('calendar_event_date_label')} *</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={fieldClass('date')}
              aria-invalid={isMissing('date')}
              required
            />
          </div>
          <div className="field">
            <label>{formText.timeLabel} *</label>
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className={fieldClass('time')}
              aria-invalid={isMissing('time')}
              required
            />
          </div>
          <div className="field">
            <label>{t('calendar_event_location_label')} *</label>
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className={fieldClass('location')}
              aria-invalid={isMissing('location')}
              required
            />
          </div>
          <div className="field">
            <label>{t('calendar_event_reason_label')}</label>
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="field">
            <label>{t('calendar_event_child_label')}</label>
            <select value={childId} onChange={(e) => setChildId(e.target.value)}>
              <option value={ALL_CHILDREN}>{t('assign_all_children')}</option>
              {children.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.schoolClass ? `${c.name} (${c.schoolClass})` : c.name}
                </option>
              ))}
            </select>
          </div>
          {missing.some((f) => fieldClass(f)) && (
            <p className="event-form-error" role="alert">
              {formText.requiredError}
            </p>
          )}
          <div className="event-form-actions">
            <button className="scan-btn" onClick={resetForm}>
              {t('cancel')}
            </button>
            <button className="scan-btn primary" onClick={submit}>
              {t('save')}
            </button>
          </div>
        </div>
      )}

      {viewMode === 'day' ? (
        <div className="day-view">
          <div className="week-nav">
            <button onClick={goPrevDay} aria-label={t('calendar_day_prev')}>
              <PrevIcon size={18} strokeWidth={2} />
            </button>
            <a onClick={goToday}>{t('calendar_today_label')}</a>
            <button onClick={goNextDay} aria-label={t('calendar_day_next')}>
              <NextIcon size={18} strokeWidth={2} />
            </button>
          </div>

          {(() => {
            const iso = toIsoDate(dayCursor);
            const isToday = iso === today;
            const dayEvents = events
              .filter((e) => e.date === iso)
              .slice()
              .sort(compareByTime);
            return (
              <div className={isToday ? 'week-day-card today' : 'week-day-card'}>
                <div className="week-day-head">
                  <span className="week-day-name">{t(WEEKDAY_KEYS[weekdayIndex(dayCursor)])}</span>
                  <span className="week-day-date nums">
                    {iso.slice(8, 10)}.{iso.slice(5, 7)}.{iso.slice(0, 4)}
                  </span>
                  {isToday && <span className="week-today-badge">{t('calendar_today_label')}</span>}
                  <button
                    className="week-day-add"
                    onClick={() => openFormForDate(iso)}
                    aria-label={t('calendar_week_add_event')}
                  >
                    <Plus size={16} strokeWidth={2} />
                  </button>
                </div>
                {dayEvents.length === 0 ? (
                  <p className="week-day-empty">{t('calendar_no_events')}</p>
                ) : (
                  <div className="calendar-list">{dayEvents.map((e) => renderRow(e, false))}</div>
                )}
              </div>
            );
          })()}
        </div>
      ) : viewMode === 'list' ? (
        <>
          {upcoming.length === 0 ? (
            <div className="empty-state actionable" onClick={() => setShowForm(true)}>
              <div className="empty-state-icon">
                <CalendarX2 size={26} strokeWidth={2} />
              </div>
              <p>{t('calendar_no_events')}</p>
            </div>
          ) : (
            <div className="calendar-list">{upcoming.map((e) => renderRow(e))}</div>
          )}

          {expired.length > 0 && (
            <>
              <div className="sec">
                <h3>{t('calendar_expired_title')}</h3>
              </div>
              <div className="calendar-list">{expired.map((e) => renderRow(e))}</div>
            </>
          )}

          {/* Only once there's something in the calendar: on an empty one this
              would be a tip about managing appointments nobody has yet. */}
          {events.length > 0 && <GuideTipCard articleId="termine" />}
        </>
      ) : (
        <div className="week-view">
          <div className="week-nav">
            <button onClick={goPrevWeek} aria-label={t('calendar_week_prev')}>
              <PrevIcon size={18} strokeWidth={2} />
            </button>
            <a onClick={goCurrentWeek}>{t('calendar_today_label')}</a>
            <button onClick={goNextWeek} aria-label={t('calendar_week_next')}>
              <NextIcon size={18} strokeWidth={2} />
            </button>
          </div>

          {weekDays.map((day, i) => {
            const iso = toIsoDate(day);
            const isToday = iso === today;
            const dayEvents = events
              .filter((e) => e.date === iso)
              .slice()
              .sort(compareByTime);
            return (
              <div className={isToday ? 'week-day-card today' : 'week-day-card'} key={iso}>
                <div className="week-day-head">
                  <span className="week-day-name">{t(WEEKDAY_KEYS[i])}</span>
                  <span className="week-day-date nums">{iso.slice(8, 10)}.{iso.slice(5, 7)}</span>
                  {isToday && <span className="week-today-badge">{t('calendar_today_label')}</span>}
                  <button
                    className="week-day-add"
                    onClick={() => openFormForDate(iso)}
                    aria-label={t('calendar_week_add_event')}
                  >
                    <Plus size={16} strokeWidth={2} />
                  </button>
                </div>
                {dayEvents.length === 0 ? (
                  <p className="week-day-empty">{t('calendar_no_events')}</p>
                ) : (
                  <div className="calendar-list">{dayEvents.map((e) => renderRow(e, false))}</div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </TabLayout>
  );
}
