/** The manual appointment form: title, date, time and place are required,
 * everything else is optional, and an older event that only had its place
 * under "with whom" opens with that carried over instead of a blank required
 * field. */
import { describe, it, expect } from 'vitest';
import { EVENT_FORM_TEXT, initialLocation, missingEventFields } from '../src/lib/eventForm';
import { LANGS } from '../src/context/translations';

const FULL = { title: 'Elternsprechtag', date: '2026-12-15', time: '16:30', location: 'Volksschule Linz' };

describe('missingEventFields', () => {
  it('lets a complete appointment be saved', () => {
    expect(missingEventFields(FULL)).toEqual([]);
  });

  it('names every empty required field, in form order', () => {
    expect(missingEventFields({ title: '', date: '', time: '', location: '' })).toEqual([
      'title',
      'date',
      'time',
      'location',
    ]);
  });

  it('requires the time and the place, not only title and date', () => {
    expect(missingEventFields({ ...FULL, time: '' })).toEqual(['time']);
    expect(missingEventFields({ ...FULL, location: '' })).toEqual(['location']);
  });

  it('treats whitespace as empty', () => {
    expect(missingEventFields({ ...FULL, title: '   ', location: ' \n' })).toEqual(['title', 'location']);
  });
});

describe('initialLocation', () => {
  it('keeps the place when there is one', () => {
    expect(initialLocation({ location: 'Landstraße 5', provider: 'Dr. Huber' })).toBe('Landstraße 5');
  });

  it('falls back to "with whom" for events saved before that field was removed', () => {
    expect(initialLocation({ provider: 'Dr. Huber, Landstraße 5' })).toBe('Dr. Huber, Landstraße 5');
    expect(initialLocation({ location: '  ', provider: 'Dr. Huber' })).toBe('Dr. Huber');
  });

  it('is empty when neither is set', () => {
    expect(initialLocation({})).toBe('');
  });
});

describe('form text', () => {
  it('exists for every app language and never calls the time optional', () => {
    for (const lang of LANGS) {
      expect(EVENT_FORM_TEXT[lang].timeLabel, lang).not.toMatch(/\(/);
      expect(EVENT_FORM_TEXT[lang].requiredError.trim(), lang).not.toBe('');
    }
  });
});
