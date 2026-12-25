// Lesson length is a rule of the category. Prices are data: directors publish them as sale versions.
export const LESSON_MINUTES = { SCHOOL_EDUCATION: 60, FUTURE_SKILLS: 90 } as const;
export type SubjectCategory = keyof typeof LESSON_MINUTES;
export const SUBJECT_CATEGORIES = Object.keys(LESSON_MINUTES) as SubjectCategory[];
/** A subscription covers at least a month of lessons in both categories. */
export const MIN_PACKAGE_LESSONS = 8;
