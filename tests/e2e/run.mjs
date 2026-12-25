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

try {
  const { origin, people } = stand;
  await Promise.all([
    person('director', {}, [
      [
        'the director creates a key and opens the cabinet',
        async (page) => {
          await signIn(page, origin, people.director, { key: 'first' });
          await heading(page, 'Главная');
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
          await page.getByText('Пн 09:00–20:00').waitFor();
        },
      ],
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
    ]),
    person('teacher', {}, [
      [
        'the teacher sends an account for payments',
        async (page) => {
          await signIn(page, origin, people.teacher, { key: 'first' });
          await heading(page, 'Мои документы');
          await page.getByRole('button', { name: /Указать счёт|Сменить счёт/ }).click();
          await page.getByLabel('Получатель').fill('Тестовый преподаватель');
          await page.getByLabel('IBAN').fill('MD24AG000225100013104168');
          await page.getByLabel('Банк').fill('Тестовый банк');
          await page.getByRole('button', { name: 'Отправить на проверку' }).click();
          await page.getByText('Отправлено на проверку').waitFor();
        },
      ],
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
