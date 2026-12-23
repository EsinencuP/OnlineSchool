// Lists every HTTP operation with the roles the server lets in, read from the running code.
// `node scripts/access-matrix.mjs` rewrites the generated part of docs/access-matrix.md.
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
requireApi('reflect-metadata');
const { NestFactory, ModulesContainer, MetadataScanner } = requireApi('@nestjs/core');
const { AppModule } = await import('../apps/api/dist/app.module.js');
const { ACCESS } = await import('../apps/api/dist/core/rbac/decorators.js');
const { PolicyService } = await import('../apps/api/dist/core/policy/policy.service.js');

const METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'ALL', 'OPTIONS', 'HEAD'];
const ROLES = ['DIRECTOR', 'MANAGER', 'TEACHER', 'STUDENT', 'TECH_OPERATOR'];
export const documentUrl = new URL('../docs/access-matrix.md', import.meta.url);
const START = '<!-- operations:start -->';
const END = '<!-- operations:end -->';

// What happens to an operation when families start paying teachers. First match wins.
const TRANSITION = [
  [/^\/api\/v1\/(payouts|accruals)/, 'Закрыть: выплат преподавателю нет', '3.1'],
  [/^\/api\/v1\/(director|teacher)\/payroll/, 'Заменить ведомостью комиссии', '3.9'],
  [/^\/api\/v1\/payments\/\{id\}\/confirm/, 'Закрыть: оплату подтверждает менеджер', '3.16'],
  [/^\/api\/v1\/director\/(payments|distributions)/, 'Оставить только спорные случаи', '3.16'],
  [
    /^\/api\/v1\/manager\/(payments|students\/\{studentId\}\/(payments|distributions))/,
    'Добавить исполнителя, квитанцию и подтверждение',
    '3.16',
  ],
  [
    /^\/api\/v1\/manager\/(subscriptions|students\/\{studentId\}\/subscriptions)/,
    'Добавить договор, исполнителя и скидку',
    '3.16',
  ],
  [/refund/, 'Переводит преподаватель', '3.10'],
  [/^\/api\/v1\/(director\/)?periods/, 'Закрывать месяц комиссии', '3.11'],
  [
    /^\/api\/v1\/(payments|distributions|distribution-corrections|subscriptions|entitlements|ledger|temporary-access)/,
    'Общая операция: закрыть, когда кабинеты перейдут на операции ролей',
    '3.15',
  ],
  [/^\/api\/v1\/director\/sale-conditions/, 'Добавить категории и историю цен', '2.1'],
  [
    /^\/api\/v1\/(lessons|recurring-slots|manager\/(lessons|schedule|students\/\{studentId\}\/lessons))/,
    'Добавить группу',
    '4.2',
  ],
];

function transition(path) {
  const [, text, task] = TRANSITION.find(([pattern]) => pattern.test(path)) ?? [];
  if (!text) return 'Остаётся';
  return `${text} ([${task}](release/MASTER_DEVELOPMENT_PLAN.md#t${task.replace('.', '-')}))`;
}

export async function operations() {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  try {
    await app.init();
    const policy = app.get(PolicyService, { strict: false });
    const scanner = new MetadataScanner();
    const found = new Map();
    for (const module of app.get(ModulesContainer).values())
      for (const { metatype, instance } of module.controllers.values()) {
        if (!instance) continue;
        for (const name of scanner.getAllMethodNames(metatype.prototype)) {
          const handler = metatype.prototype[name];
          const method = Reflect.getMetadata('method', handler);
          if (method === undefined) continue;
          const meta = (key) =>
            Reflect.getMetadata(key, handler) ?? Reflect.getMetadata(key, metatype);
          const roles = meta(ACCESS.roles);
          const permissions = meta(ACCESS.permissions);
          const isPublic = Boolean(meta(ACCESS.public));
          const allowed = ROLES.filter(
            (role) =>
              (!roles?.length || roles.includes(role)) &&
              (permissions ?? []).every((item) => policy.hasPermission({ roles: [role] }, item)),
          );
          for (const base of [Reflect.getMetadata('path', metatype)].flat())
            for (const tail of [Reflect.getMetadata('path', handler)].flat()) {
              const path =
                '/' +
                [base, tail]
                  .join('/')
                  .split('/')
                  .filter(Boolean)
                  .map((part) => part.replace(/^:(\w+)$/, '{$1}'))
                  .join('/');
              found.set(`${METHODS[method]} ${path}`, {
                method: METHODS[method],
                path,
                isPublic,
                closed: !isPublic && !roles && !permissions && !meta(ACCESS.authenticated),
                allowed: isPublic ? [] : allowed,
                permissions: permissions ?? [],
                mfa: Boolean(meta(ACCESS.mfa) || meta(ACCESS.verifiedMfa)),
              });
            }
        }
      }
    return [...found.values()].sort((a, b) =>
      `${a.path} ${a.method}` < `${b.path} ${b.method}` ? -1 : 1,
    );
  } finally {
    await app.close();
  }
}

const NAMES = {
  DIRECTOR: 'руководитель',
  MANAGER: 'менеджер',
  TEACHER: 'преподаватель',
  STUDENT: 'ученик',
  TECH_OPERATOR: 'техоператор',
};
function who({ isPublic, closed, allowed }) {
  if (isPublic) return 'без входа';
  if (closed) return 'никто';
  return allowed.length === ROLES.length
    ? 'любой вошедший'
    : allowed.map((role) => NAMES[role]).join(', ');
}

const CABINETS = [
  ['Вход, состояние и открытые операции', ['health', 'worker', 'auth', 'public', 'platform', 'qa']],
  ['Кабинет руководителя', ['director']],
  ['Кабинет менеджера', ['manager']],
  ['Кабинет преподавателя', ['teacher', 'teacher-availability']],
  ['Кабинет ученика', ['student']],
  ['Общие операции', null],
];

export function render(rows) {
  const section = ({ path }) => path.split('/')[3] ?? 'health';
  const lines = [`Всего операций: ${rows.length}.`, ''];
  for (const [title, names] of CABINETS) {
    const part = rows.filter((row) =>
      names
        ? names.includes(section(row))
        : !CABINETS.flatMap(([, own]) => own ?? []).includes(section(row)),
    );
    lines.push(`### ${title}: ${part.length}`, '');
    lines.push('| Операция | Кто | Новая модель |', '| --- | --- | --- |');
    for (const row of part)
      lines.push(`| \`${row.method} ${row.path}\` | ${who(row)} | ${transition(row.path)} |`);
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

export function embed(document, table) {
  const from = document.indexOf(START);
  const to = document.indexOf(END);
  if (from < 0 || to < from) throw new Error('docs/access-matrix.md lost its generated block');
  return `${document.slice(0, from + START.length)}\n\n${table}\n\n${document.slice(to)}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const document = await readFile(documentUrl, 'utf8');
  await writeFile(documentUrl, embed(document, render(await operations())));
}
