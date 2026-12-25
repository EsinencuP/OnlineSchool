import { expect, test } from '@jest/globals';
import { renderEducationPdf } from '../../apps/worker/dist/education-pdf.js';

const long = 'Ștefănescu-Țurcanu Alexandrina-Maria Преображенская '.repeat(6).trim();
export const report = (locale) => ({
  schemaVersion: 1,
  locale,
  studentName: long,
  asOf: '2026-12-24T10:00:00Z',
  timeZone: 'Europe/Chisinau',
  periodFrom: '2026-12-01',
  periodTo: '2026-12-24',
  skills: [{ subjectName: 'Matematică / Математика', skills: [], learningGoals: [] }],
  reports: [
    {
      subjectName: 'Matematică',
      teacherName: long,
      periodFrom: '2026-12-01',
      periodTo: '2026-12-24',
      lessonCount: 8,
      content: {
        achievements: long.repeat(4),
        growthAreas: '',
        recommendations: 'ăâîșț ĂÂÎȘȚ',
        teacherSignature: '',
      },
    },
  ],
  lessons: [
    {
      date: '2026-12-02T10:00:00Z',
      subjectName: 'Matematică',
      status: 'NO_SHOW',
      teacherName: long,
    },
  ],
});

test.each(['ru', 'ro', undefined])(
  'the report is made in the language of the pupil: %s',
  async (locale) => {
    const pdf = await renderEducationPdf(report(locale));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.includes('2K Academy')).toBe(true);
    expect(pdf.includes('Online Academy')).toBe(false);
  },
);
