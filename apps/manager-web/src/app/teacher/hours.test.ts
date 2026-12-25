import { describe, expect, it } from 'vitest';
import { fromSchoolInput, schoolInput, schoolIso } from '../../shared/format';
import { subtract } from './hours';

describe('hours of the school', () => {
  it('turns a clock time of the school into a moment in winter and in summer', () => {
    expect(schoolIso('2026-12-28', '14:00')).toBe('2026-12-28T12:00:00.000Z');
    expect(schoolIso('2026-07-06', '14:00')).toBe('2026-07-06T11:00:00.000Z');
    expect(schoolIso('2026-12-28', '00:30')).toBe('2026-12-27T22:30:00.000Z');
  });

  it('keeps the clock of the school around the change of time', () => {
    expect(schoolIso('2026-03-29', '01:30')).toBe('2026-03-28T23:30:00.000Z');
    expect(schoolIso('2026-03-29', '10:00')).toBe('2026-03-29T07:00:00.000Z');
    expect(schoolIso('2026-10-25', '01:30')).toBe('2026-10-24T22:30:00.000Z');
    expect(schoolIso('2026-10-25', '10:00')).toBe('2026-10-25T08:00:00.000Z');
    expect(schoolIso('2027-01-01', '00:00')).toBe('2026-12-31T22:00:00.000Z');
  });

  it('shows a moment in a form by the clock of the school and reads it back', () => {
    expect(schoolInput('2026-12-27T22:30:00.000Z')).toBe('2026-12-28T00:30');
    expect(fromSchoolInput('2026-12-28T00:30')).toBe('2026-12-27T22:30:00.000Z');
  });

  it('leaves only the time that is not taken and drops scraps shorter than half an hour', () => {
    const at = (time: string) => `2026-12-28T${time}:00.000Z`;
    const piece = (from: string, to: string) => ({ startsAt: at(from), endsAt: at(to) });
    expect(subtract(piece('10:00', '16:00'), [piece('12:00', '13:00')])).toEqual([
      piece('10:00', '12:00'),
      piece('13:00', '16:00'),
    ]);
    expect(subtract(piece('10:00', '12:00'), [piece('10:15', '11:00')])).toEqual([
      piece('11:00', '12:00'),
    ]);
    expect(subtract(piece('10:00', '12:00'), [piece('09:00', '13:00')])).toEqual([]);
    expect(subtract(piece('10:00', '12:00'), [piece('12:00', '13:00')])).toEqual([
      piece('10:00', '12:00'),
    ]);
  });
});
