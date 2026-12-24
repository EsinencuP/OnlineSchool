import type { ClientError } from '@online-school/api-contracts';
import { ERROR_MESSAGES } from './error-messages';

export type Operation = 'read' | 'write';
export interface Problem {
  code: string;
  status: number;
  message: string;
  requestId?: string;
  /** Names of rejected input fields. */
  fields: string[];
  existingId?: string;
  /** Nobody knows whether the command ran: it is repeated with the same key only. */
  unknown: boolean;
  /** The command itself never left the browser. */
  notSent?: boolean;
}

/** Refused before the server looked at the command key: says nothing about the earlier attempt. */
export const answersKey = (error: Problem) =>
  !error.unknown && !error.notSent && ![401, 403, 429].includes(error.status);

export function toProblem(error: ClientError, operation: Operation): Problem {
  const { code, status } = error;
  const unknown =
    operation === 'write' &&
    (status === 0 ||
      status >= 500 ||
      code === 'INVALID_RESPONSE' ||
      code === 'COMMAND_IN_PROGRESS');
  const listed = error.details?.fields;
  return {
    code,
    status,
    message: text(code, status, unknown),
    ...(error.requestId ? { requestId: error.requestId } : {}),
    fields: Array.isArray(listed) ? listed.filter((x): x is string => typeof x === 'string') : [],
    ...(error.existingId ? { existingId: error.existingId } : {}),
    unknown,
  };
}

function text(code: string, status: number, unknown: boolean): string {
  if (unknown)
    return 'Сервер не ответил, выполнилось ли действие. Нажмите ещё раз: повтор не создаст вторую операцию.';
  if (status === 0) return 'Нет связи с сервером. Проверьте интернет и повторите.';
  const known = Object.hasOwn(ERROR_MESSAGES, code) ? ERROR_MESSAGES[code] : undefined;
  if (known) return known;
  if (status === 401) return 'Сеанс закончился. Войдите ещё раз.';
  if (status === 403) return 'У вас нет доступа к этому действию.';
  if (status === 404) return 'Запись не найдена или вам недоступна.';
  if (status === 409) return 'Данные изменились. Обновите страницу и проверьте запись.';
  if (status === 400 || status === 422) return 'Проверьте заполнение полей.';
  if (status === 429) return 'Слишком много запросов. Подождите минуту.';
  return 'Сервер не смог ответить. Повторите позже.';
}
