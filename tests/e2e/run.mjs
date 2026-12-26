import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { openChrome, signIn } from './browser.mjs';
import { startStand } from './stand.mjs';

// Four roles sign in on a real server and do one piece of work each.
const shots = process.env.E2E_SHOTS;
if (shots) await mkdir(shots, { recursive: true });
const stand = await startStand();
const browser = await openChrome();
const failed = [];
/** Steps of one person go in order: after a failed one the rest has nothing to stand on. */
const person = async (name, options, steps) => {
  const page = await browser.person(name, options);
  for (const [index, [title, work]] of steps.entries()) {
    let error;
    await work(page).catch((x) => (error = x));
    if (shots) await page.screenshot({ path: `${shots}/${name}-${index + 1}.png`, fullPage: true });
    console.log(`${error ? '✖' : '✔'} ${title}${error ? `: ${error.message}` : ''}`);
    if (error) return failed.push(title);
  }
};
const heading = (page, name) => page.getByRole('heading', { name }).first().waitFor();
/** Every page of a cabinet opens on the real API: loaded, without a refusal, not wider than the screen. */
const everyPage = (origin, role, paths) => [
  `every page of the ${role} opens`,
  async (page) => {
    for (const path of ['', ...paths]) {
      const at = `/${role}${path && `/${path}`}`;
      await page.goto(origin + at);
      await page.locator('main h1').first().waitFor();
      await page.locator('main .skeleton').first().waitFor({ state: 'detached' });
      assert.equal(new URL(page.url()).pathname, at, `${at} sends to another page`);
      const problem = page.locator('main [role="alert"]');
      if (await problem.count()) assert.fail(`${at}: ${await problem.first().innerText()}`);
      const [wide, screen] = await page.evaluate(
        '[document.documentElement.scrollWidth, document.documentElement.clientWidth]',
      );
      assert.ok(wide <= screen, `${at} is wider than the screen: ${wide} of ${screen}`);
    }
  },
];

try {
  const { origin, people } = stand;
  await Promise.all([
    person('director', {}, [
      [
        'the director creates a key and opens the cabinet',
        async (page) => {
          await signIn(page, origin, people.director, { key: 'first' });
          await heading(page, 'Обзор');
        },
      ],
      [
        'the director sets the working hours',
        async (page) => {
          await page.goto(`${origin}/director/settings?tab=hours`);
          await page.getByRole('button', { name: 'Изменить часы работы' }).click();
          await page.getByLabel('Пн, с').fill('09:00');
          await page.getByLabel('до', { exact: true }).first().fill('20:00');
          await page.getByLabel('Основание').fill('Решение руководителя');
          await page.getByRole('button', { name: 'Назначить' }).click();
          const monday = page.locator('.hours-week li', { hasText: 'Пн' });
          await monday.getByText('09:00–20:00').waitFor();
        },
      ],
      everyPage(origin, 'director', [
        'decisions',
        'team',
        'finance',
        'finance/payments',
        'finance/periods',
        'settings',
        'system',
      ]),
    ]),
    person('manager', {}, [
      [
        'the manager signs in and goes on line',
        async (page) => {
          await signIn(page, origin, people.manager, { key: 'first' });
          await heading(page, 'Сегодня');
          await page.getByRole('button', { name: 'На связи' }).click();
          await page.locator('[aria-pressed="true"]', { hasText: 'На связи' }).waitFor();
        },
      ],
      [
        'a cabinet of another role stays closed',
        async (page) => {
          await page.goto(`${origin}/director/settings`);
          await heading(page, 'Сегодня');
        },
      ],
      everyPage(origin, 'manager', ['tasks', 'leads', 'schedule', 'students', 'payments']),
      [
        'the manager sees a whole month of lessons',
        async (page) => {
          await page.goto(`${origin}/manager/schedule`);
          await page.getByRole('button', { name: 'Месяц', exact: true }).click();
          await page.getByRole('region', { name: /^Месяц: / }).waitFor();
          assert.equal(await page.locator('main [role="alert"]').count(), 0);
        },
      ],
    ]),
    person('teacher', {}, [
      [
        'the teacher sends an account for payments',
        async (page) => {
          await signIn(page, origin, people.teacher, { key: 'first' });
          await page.getByRole('link', { name: /Документы/ }).click();
          await heading(page, 'Мои документы');
          await page.getByRole('button', { name: /Указать счёт|Сменить счёт/ }).click();
          await page.getByLabel('Получатель').fill('Тестовый преподаватель');
          await page.getByLabel('IBAN').fill('MD24AG000225100013104168');
          await page.getByLabel('Банк').fill('Тестовый банк');
          await page.getByRole('button', { name: 'Отправить на проверку' }).click();
          await page.getByText('Отправлено на проверку').waitFor();
        },
      ],
      everyPage(origin, 'teacher', [
        'schedule',
        'journal',
        'students',
        'homework',
        'checkpoints',
        'materials',
        'commission',
        'papers',
        'notifications',
        'profile',
      ]),
    ]),
    person('student', { viewport: { width: 375, height: 812 } }, [
      [
        'the pupil replaces the temporary password on a phone',
        async (page) => {
          await signIn(page, origin, people.student);
          await page.getByLabel('Временный пароль').fill(people.student.password);
          await page.getByLabel('Новый пароль').fill(`${people.student.password}-new`);
          await page.getByRole('button', { name: 'Сохранить' }).click();
          await heading(page, /Привет/);
          const wide = await page.evaluate('document.documentElement.scrollWidth');
          assert.ok(wide <= 375, `the page is wider than the phone: ${wide}`);
        },
      ],
      everyPage(origin, 'student', [
        'lessons',
        'homework',
        'path',
        'reports',
        'materials',
        'plan',
        'notifications',
        'profile',
      ]),
    ]),
  ]);
  if (browser.problems.length) failed.push(`errors in the browser: ${browser.problems.join('; ')}`);
} finally {
  await browser.chrome.close();
  if (failed.length) console.error(stand.problems().join('\n').slice(-3000));
  await stand.stop();
}
if (failed.length) {
  console.error(`Failed: ${failed.join('; ')}`);
  process.exitCode = 1;
}
