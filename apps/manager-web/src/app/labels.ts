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

export const LEAD_STAGE: Record<string, Label> = {
  NEW: of('Новая', 'blue'),
  IN_PROGRESS: of('В работе', 'violet'),
  TRIAL: of('Пробный урок', 'yellow'),
  AWAITING_PAYMENT: of('Ждём оплату', 'coral'),
  CONVERTED: of('Стал учеником', 'teal'),
  LOST: of('Закрыта'),
};
export const LEAD_SOURCE: Record<string, string> = {
  PHONE: 'Звонок',
  MESSENGER: 'Мессенджер',
  SITE: 'Сайт',
  REFERRAL: 'Рекомендация',
  OTHER: 'Другое',
};
export const LOST_REASON: Record<string, string> = {
  NOT_INTERESTED: 'Передумали',
  PRICE: 'Не подошла цена',
  NO_CONTACT: 'Нет связи',
  COMPETITOR: 'Выбрали другую школу',
  SCHEDULE_MISMATCH: 'Не подошло расписание',
  TRIAL_NO_SHOW: 'Не пришли на пробный',
  OTHER: 'Другое',
};
export const TRIAL_OUTCOME: Record<string, Label> = {
  PENDING: of('Ожидается', 'yellow'),
  ATTENDED: of('Состоялся', 'teal'),
  NO_SHOW: of('Не пришёл', 'coral'),
  CANCELLED: of('Отменён'),
};
export const TASK_TYPE: Record<string, Label> = {
  LEAD_FOLLOWUP: of('Связаться с заявкой', 'blue'),
  ASSIGN_TEACHER: of('Подобрать преподавателя', 'violet'),
  RESCHEDULE_REQUEST: of('Перенос урока', 'yellow'),
  CHARGE_DISPUTE: of('Спор по занятию', 'coral'),
  SUBSCRIPTION_EXPIRING: of('Период заканчивается', 'teal'),
  GENERAL: of('Задача'),
  // Names kept by the database for the same tasks.
  ATTENDANCE_DISPUTE: of('Спор по занятию', 'coral'),
  MANUAL: of('Задача'),
  FOLLOW_UP: of('Задача'),
  PAYMENT_FOLLOW_UP: of('Оплата', 'blue'),
};
export const APPROVAL: Record<string, string> = {
  AWAITING_DIRECTOR: 'Руководитель решает, вернуть ли занятие.',
  MANUAL_FINANCE_REVIEW: 'Руководитель разбирает спор вручную.',
  AWAITING_SCHEDULE_APPROVAL: 'Руководитель согласует перенос.',
};
export const ESCALATION: Record<string, Label> = {
  OPEN: of('Ждёт руководителя', 'coral'),
  ACCEPTED: of('Принята', 'yellow'),
  CLOSED: of('Закрыта', 'teal'),
};
export const TASK_STATUS: Record<string, Label> = {
  OPEN: of('Ждёт', 'blue'),
  IN_PROGRESS: of('В работе', 'yellow'),
  RESOLVED: of('Сделано', 'teal'),
  REJECTED: of('Отклонено'),
};
export const LESSON_STATE: Record<string, Label> = {
  SCHEDULED: of('Назначен', 'blue'),
  STAR_PENDING: of('Ждёт итога', 'violet'),
  CONDUCTED: of('Проведён', 'teal'),
  CANCELLED: of('Отменён'),
  DISPUTED: of('Спор', 'coral'),
};
export const CHANNEL: Record<string, string> = {
  CALL: 'Звонок',
  WHATSAPP: 'WhatsApp',
  TELEGRAM: 'Telegram',
  MESSAGE: 'Сообщение',
  EMAIL: 'Письмо',
  OTHER: 'Другое',
};
export const CONTACT_RESULT: Record<string, Label> = {
  REACHED: of('Поговорили', 'teal'),
  NO_ANSWER: of('Не ответили', 'yellow'),
  CALLBACK_REQUESTED: of('Просят перезвонить', 'blue'),
  DECLINED: of('Отказались', 'coral'),
  WRONG_CONTACT: of('Неверный контакт', 'coral'),
  OTHER: of('Другое'),
};
export const PUPIL_STATUS: Record<string, Label> = {
  LEAD: of('Ещё не занимается', 'yellow'),
  ACTIVE: of('Учится', 'teal'),
  FROZEN: of('Заморозка', 'violet'),
  EXPIRED: of('Период закончился', 'coral'),
  ARCHIVED: of('В архиве'),
};
export const SUBJECT_STATE: Record<string, Label> = {
  ACTIVE: of('Идёт', 'teal'),
  PAUSED: of('Пауза', 'yellow'),
  ENDED: of('Завершён'),
};
export const SUBJECT_EVENT: Record<string, string> = {
  PAUSED: 'Пауза',
  FINISHED: 'Завершение',
  RETURNED: 'Возвращение',
};
export const ARCHIVE_BLOCKER: Record<string, string> = {
  SUBJECTS: 'завершите предметы',
  LESSONS: 'дождитесь итогов уроков',
  RECEIPTS: 'проверьте квитанции',
  TASKS: 'закройте задачи',
  LEAD: 'закройте заявку',
};
export const FAMILY_ROLE: Record<string, string> = {
  PARENT: 'Родитель',
  LEGAL_GUARDIAN: 'Опекун',
  AUTHORIZED_CONTACT: 'Доверенное лицо',
  OTHER: 'Другой контакт',
};
export const VERIFICATION: Record<string, Label> = {
  PENDING: of('Не подтверждён', 'yellow'),
  VERIFIED: of('Подтверждён', 'teal'),
  REJECTED: of('Отклонён', 'coral'),
  DISPUTED: of('Есть спор', 'coral'),
  REVOKED: of('Права отозваны'),
};
export const CONTRACT_STATUS: Record<string, Label> = {
  SCHEDULED: of('Начнётся позже', 'yellow'),
  ACTIVE: of('Действует', 'teal'),
  ENDED: of('Закончился'),
};
export const PURCHASE_STATE: Record<string, Label> = {
  AWAITING_PAYMENT: of('Ждём оплату', 'yellow'),
  CHECKING: of('Квитанция на проверке', 'blue'),
  PARTLY_PAID: of('Оплачена часть', 'yellow'),
  HALF_OPEN: of('Открыта половина', 'violet'),
  PAID: of('Оплачена', 'teal'),
  CLOSED: of('Закрыта'),
};
export const RECEIPT_STATE: Record<string, Label> = {
  CHECKING: of('Проверить', 'blue'),
  QUESTION: of('Есть вопрос', 'coral'),
  VERIFIED: of('Проверена', 'teal'),
  REJECTED: of('Отклонена'),
  REVOKED: of('Отозвана', 'coral'),
};
export const RECEIPT_QUESTION: Record<string, string> = {
  UNCLEAR: 'Плохо видно',
  DUPLICATE: 'Похоже на повтор',
  FAKE: 'Похоже на подделку',
  OTHER_RECIPIENT: 'Другой получатель',
  DISPUTE: 'Семья или преподаватель не согласны',
};
export const PERIOD_STATUS: Record<string, Label> = {
  ACTIVE: of('Действует', 'teal'),
  FROZEN: of('Заморожен', 'violet'),
  EXPIRED: of('Закончился', 'coral'),
  CANCELLED: of('Отменён'),
};
export const FREEZE_REASON: Record<string, string> = {
  ILLNESS: 'Болезнь',
  TRAVEL: 'Поездка',
  FAMILY: 'Семейные дела',
  OTHER: 'Другое',
};
export const DOCUMENT_KIND: Record<string, string> = {
  PAYMENT_DETAILS: 'Реквизиты для оплаты',
  PAYMENT_CONFIRMATION: 'Подтверждение оплаты',
  LESSON_SUMMARY: 'Сводка по занятиям',
};
export const options = (map: Record<string, string | Label>) =>
  Object.entries(map).map(([code, x]) => [code, typeof x === 'string' ? x : x.text] as const);

const DAY_NAMES = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
/** "Пн–Пт 09:00–20:00, Сб 10:00–16:00, Вс выходной": neighbours with equal hours share one range. */
export function hoursText(days: { day: number; opens: string; closes: string }[]) {
  const hours = DAY_NAMES.map((_, i) => {
    const day = days.find((x) => x.day === i + 1);
    return day ? `${day.opens}–${day.closes}` : 'выходной';
  });
  const parts: string[] = [];
  for (let from = 0; from < 7;) {
    let to = from;
    while (to < 6 && hours[to + 1] === hours[from]) to += 1;
    parts.push(`${DAY_NAMES[from]}${to > from ? `–${DAY_NAMES[to]}` : ''} ${hours[from]}`);
    from = to + 1;
  }
  return parts.join(', ');
}
