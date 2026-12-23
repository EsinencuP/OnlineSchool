export { err, ok } from './result.js';
export type { Err, Ok, Result } from './result.js';
export { LESSON_MINUTES, MIN_PACKAGE_LESSONS, SUBJECT_CATEGORIES } from './subject-category.js';
export type { SubjectCategory } from './subject-category.js';

export const SERVICE_NAMES = { api: 'api', worker: 'worker' } as const;
