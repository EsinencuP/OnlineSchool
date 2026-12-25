import { createHash } from 'node:crypto';

export const DOCUMENT_KINDS = [
  'PAYMENT_DETAILS',
  'PAYMENT_CONFIRMATION',
  'LESSON_SUMMARY',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const DOCUMENT_LOCALES = ['ro', 'ru'] as const;
export type DocumentLocale = (typeof DOCUMENT_LOCALES)[number];
export type TemplateText = { intro: string; note: string };
/** Only the words around the facts are a template; the facts and their order belong to the code. */
export type TemplateContent = Record<DocumentLocale, TemplateText> & { validDays: number | null };

export type LessonResult = 'HELD' | 'LATE_CANCELLATION' | 'NO_SHOW';
/** Everything the paper says, frozen on the day of issue. A field is only ever added. */
export type DocumentData = {
  schemaVersion: 1;
  operator: { name: string; form: string; registration: string | null };
  executor: { name: string; form: string; registration: string | null };
  contract: { ref: string; signedOn: string };
  payer: string;
  pupil: { name: string; code: string };
  subject: string;
  currency: string;
  lessons: number;
  listPrice: string;
  lessonPrice: string;
  price: string;
  paid: string;
  due: string;
  details?: {
    beneficiary: string;
    bank: string;
    account: string;
    purpose: string;
    validUntil: string;
  };
  receipt?: { paidOn: string; bankRef: string | null; payer: string; amount: string };
  rights?: {
    opened: number;
    later: number;
    used: number;
    remaining: number;
    useUntil: string | null;
  };
  history?: { at: string; result: LessonResult }[];
};

const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .filter(([, v]) => v !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, v]) => [k, canonical(v)]),
        )
      : value;
/** The order of keys is lost in the database, so the seal does not depend on it. */
export const documentSeal = (data: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(canonical(data)))
    .digest('hex');
export const documentNumber = (row: { series: string; year: number; number: number }) =>
  `${row.series}-${row.year}-${String(row.number).padStart(5, '0')}`;
export const documentKey = (id: string, locale: DocumentLocale) =>
  `issued-documents/${id}/${locale}.pdf`;
/** Short reference of a contract or a pupil: no name travels through the bank. */
export const shortCode = (id: string) => id.replace(/-/g, '').slice(0, 8).toUpperCase();
export const DOCUMENT_TOPIC = 'document.issue.v1';

/** A neutral start for the director; nothing is issued until a text is published. */
export const SUGGESTED: Record<DocumentKind, TemplateContent> = {
  PAYMENT_DETAILS: {
    ro: {
      intro:
        'Achitați lecțiile direct profesorului, prin transfer bancar. Platforma nu primește banii dumneavoastră.',
      note: 'După plată trimiteți managerului dovada plății în format PDF. Dacă primiți alte date bancare, nu plătiți și sunați managerul.',
    },
    ru: {
      intro:
        'Оплатите занятия напрямую преподавателю банковским переводом. Платформа ваши деньги не принимает.',
      note: 'После оплаты отправьте менеджеру квитанцию в PDF. Если вам прислали другие реквизиты, не платите и позвоните менеджеру.',
    },
    validDays: 5,
  },
  PAYMENT_CONFIRMATION: {
    ro: {
      intro: 'Dovada plății a fost verificată, lecțiile sunt disponibile.',
      note: 'Banii au fost achitați profesorului. Documentul nu este bon de casă sau factură fiscală.',
    },
    ru: {
      intro: 'Квитанция проверена, занятия открыты.',
      note: 'Деньги оплачены преподавателю. Документ не является кассовым чеком или налоговой накладной.',
    },
    validDays: null,
  },
  LESSON_SUMMARY: {
    ro: {
      intro: 'Lecțiile achitate și cele folosite până la data documentului.',
      note: 'Dacă observați o diferență, scrieți managerului.',
    },
    ru: {
      intro: 'Оплаченные и использованные занятия на дату документа.',
      note: 'Если вы видите расхождение, напишите менеджеру.',
    },
    validDays: null,
  },
};
