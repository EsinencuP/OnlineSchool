import type { Tone } from '../shared/ui';

/** Server codes in the words of the academy. Missing codes are shown as they come. */
export interface Label {
  text: string;
  tone: Tone;
}
const of = (text: string, tone: Tone = 'neutral'): Label => ({ text, tone });
export const label = (map: Record<string, Label>, code: string): Label => map[code] ?? of(code);

export const AVAILABILITY: Record<string, Label> = {
  AVAILABLE: of('На смене', 'teal'),
  UNAVAILABLE: of('Недоступен', 'coral'),
  OFF_SHIFT: of('Не на смене'),
};
export const ACCESS: Record<string, Label> = {
  INVITED: of('Приглашение отправлено', 'yellow'),
  INVITATION_NEEDED: of('Нужно приглашение', 'coral'),
  SECOND_FACTOR_NEEDED: of('Не создан ключ входа', 'yellow'),
  READY: of('Работает', 'teal'),
  CLOSED: of('Отключён'),
};
export const CANDIDATE: Record<string, Label> = {
  OPEN: of('На рассмотрении', 'yellow'),
  ACCEPTED: of('Принят', 'teal'),
  REJECTED: of('Отказ', 'coral'),
};
export const CANDIDATE_STEP: Record<string, string> = {
  DOCUMENTS: 'Документы',
  INTERVIEW: 'Собеседование',
  DEMO_LESSON: 'Демо-урок',
};
export const PAPER: Record<string, Label> = {
  PENDING: of('Ждёт проверки', 'yellow'),
  VERIFIED: of('Проверено', 'teal'),
  REJECTED: of('Отклонено', 'coral'),
  REPLACED: of('Заменено'),
};
export const ADMISSION: Record<string, string> = {
  EXECUTOR_STATUS: 'проверенный статус исполнителя',
  REQUISITES: 'проверенные реквизиты',
  CONTRACT: 'действующий договор',
  RULES: 'принятый регламент',
  SECOND_FACTOR: 'ключ входа',
};
export const CATEGORY: Record<string, string> = {
  SCHOOL_EDUCATION: 'Школьные предметы',
  FUTURE_SKILLS: 'Future Skills',
};
export const VERSION: Record<string, Label> = {
  ACTIVE: of('Действует', 'teal'),
  SCHEDULED: of('Начнётся позже', 'yellow'),
  RETIRED: of('Закончилась'),
  ENDED: of('Закончилась'),
};
export const CONTRACT_KIND: Record<string, string> = {
  TEACHER_OPERATOR: 'Договор преподавателя с академией',
  TEACHER_FAMILY: 'Договор преподавателя с семьёй',
  PLATFORM_TERMS: 'Условия платформы',
  DATA_CONSENT: 'Согласие на обработку данных',
  TEACHER_RULES: 'Регламент преподавателя',
};
export const MAIL_FAILURE: Record<string, string> = {
  NO_DELIVERY_CHANNEL: 'нет адреса',
  DELIVERY_FAILED: 'почта не приняла письмо',
  DELIVERY_UNCONFIRMED: 'почта не подтвердила доставку',
};
export const LOCALE: Record<string, string> = { ru: 'на русском', ro: 'на румынском' };

const DAY_NAMES = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
export const hoursText = (days: { day: number; opens: string; closes: string }[]) =>
  DAY_NAMES.map((name, index) => {
    const day = days.find((x) => x.day === index + 1);
    return `${name} ${day ? `${day.opens}–${day.closes}` : 'выходной'}`;
  }).join(', ');
