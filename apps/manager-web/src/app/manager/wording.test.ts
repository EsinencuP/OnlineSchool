import type { ManagerLessonDto } from '@online-school/api-contracts';
import { describe, expect, it } from 'vitest';
import { conversionText } from './data';
import { lessonState } from './Lesson';

const now = '2026-12-25T12:00:00.000Z';
const lesson = (x: Partial<ManagerLessonDto>) =>
  ({
    status: 'SCHEDULED',
    startsAt: '2026-12-26T12:00:00.000Z',
    endsAt: '2026-12-26T13:00:00.000Z',
    meetLink: 'https://meet.google.com/abc',
    chargedLessons: 0,
    ...x,
  }) as ManagerLessonDto;
const text = (x: Partial<ManagerLessonDto>) => lessonState(lesson(x), now).text;

describe('state of a lesson for the manager', () => {
  it('tells a charged lesson that did not take place from a free cancellation', () => {
    expect(text({ status: 'CANCELLED', chargedLessons: 1 })).toBe('Не состоялся, списан');
    expect(text({ status: 'CANCELLED' })).toBe('Отменён');
  });
  it('asks for a link before the lesson and for a result after it', () => {
    expect(text({})).toBe('Назначен');
    expect(text({ meetLink: null })).toBe('Нет ссылки');
    expect(text({ startsAt: '2026-12-25T11:30:00.000Z' })).toBe('Идёт');
    expect(text({ endsAt: now, meetLink: null })).toBe('Ждёт итога');
  });
});

describe('conversion of requests', () => {
  it('does not show zero percent: the server sends zero also when nobody applied', () => {
    expect(conversionText(0)).not.toContain('%');
    expect(conversionText(2550)).toContain('25,5%');
  });
});
