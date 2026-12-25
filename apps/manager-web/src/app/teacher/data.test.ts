import type { TeacherLessonCardDto } from '@online-school/api-contracts';
import { describe, expect, it } from 'vitest';
import { lessonMark } from './data';

const card = (over: object) => ({ reports: [], ...over }) as unknown as TeacherLessonCardDto;

describe('the state of a lesson in the words of the teacher', () => {
  it('tells a cancelled lesson from one that did not take place', () => {
    expect(lessonMark(card({ state: 'CANCELLED', latestReportResult: null }))).toBe('CANCELLED');
    expect(lessonMark(card({ state: 'CANCELLED', latestReportResult: 'NOT_CONDUCTED' }))).toBe(
      'NOT_HELD',
    );
  });

  it('names a missed lesson only by the report in force', () => {
    const missed = { state: 'CANCELLED', latestReportResult: 'NOT_CONDUCTED' };
    const report = (current: boolean, studentNoShow: boolean) => ({ current, studentNoShow });
    expect(lessonMark(card({ ...missed, reports: [report(true, true)] }))).toBe('NO_SHOW');
    expect(
      lessonMark(card({ ...missed, reports: [report(false, true), report(true, false)] })),
    ).toBe('NOT_HELD');
  });

  it('keeps every other state as it is', () => {
    expect(lessonMark(card({ state: 'CONDUCTED', latestReportResult: 'CONDUCTED' }))).toBe(
      'CONDUCTED',
    );
  });
});
