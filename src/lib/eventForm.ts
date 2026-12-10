import type { Lang } from '../context/translations';

/** The manual appointment form in the calendar.
 *
 * Title, date, time and place are required: an appointment without a time or
 * a place is not one a parent can actually turn up to, and the reminder and the
 * calendar export both read better with them. Reason and family member stay
 * optional.
 *
 * "With whom" (provider) is no longer asked for — for the people using Brifo it
 * meant the same as the place ("Dr. X, Landstraße 5"), and two fields for one
 * answer made the form look longer than it is. Events that already carry a
 * provider keep it: it is still shown, still exported and still used as the
 * reply recipient. */

export type RequiredEventField = 'title' | 'date' | 'time' | 'location';

export const REQUIRED_EVENT_FIELDS: readonly RequiredEventField[] = ['title', 'date', 'time', 'location'];

export interface EventFormValues {
  title: string;
  date: string;
  time: string;
  location: string;
}

/** The required fields that are still empty (whitespace counts as empty), in
 * form order. An empty list means the form can be saved. */
export function missingEventFields(values: EventFormValues): RequiredEventField[] {
  return REQUIRED_EVENT_FIELDS.filter((field) => !values[field].trim());
}

/** The place to show when an existing event is opened for editing. Older
 * events may have the place written under "with whom" only; rather than make
 * the parent retype it into the now-required place field, it is carried over. */
export function initialLocation(event: { location?: string; provider?: string }): string {
  return event.location?.trim() || event.provider?.trim() || '';
}

/** The two strings this form needs that the shared tables do not have: the
 * time label without "(optional)" — the shared `calendar_event_time_label`
 * still says it is — and the message under the form when Save is tapped with
 * a required field empty. Kept here, next to the rule they describe, so the
 * rule and its wording change together. Arabic is Fusha and addresses the
 * reader without gender ("يرجى …"), so it needs no `arByGender` variant. */
export const EVENT_FORM_TEXT: Record<Lang, { timeLabel: string; requiredError: string }> = {
  ar: { timeLabel: 'الساعة', requiredError: 'يرجى إدخال العنوان والتاريخ والساعة والمكان لحفظ الموعد.' },
  de: { timeLabel: 'Uhrzeit', requiredError: 'Bitte fülle Titel, Datum, Uhrzeit und Ort aus, um den Termin zu speichern.' },
  tr: { timeLabel: 'Saat', requiredError: 'Randevuyu kaydetmek için lütfen başlık, tarih, saat ve yeri doldurun.' },
  fa: { timeLabel: 'ساعت', requiredError: 'لطفاً برای ذخیرهٔ قرار، عنوان، تاریخ، ساعت و مکان را وارد کنید.' },
  en: { timeLabel: 'Time', requiredError: 'Please fill in the title, date, time and location to save the appointment.' },
  uk: { timeLabel: 'Час', requiredError: 'Щоб зберегти зустріч, заповніть назву, дату, час і місце.' },
};
