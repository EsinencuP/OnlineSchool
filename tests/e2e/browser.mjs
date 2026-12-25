import { chromium } from 'playwright-core';

/** Chrome of this computer with a software passkey per person, as a real device would hold it. */
export async function openChrome() {
  const chrome = await chromium.launch({ channel: process.env.E2E_BROWSER ?? 'chrome' });
  const problems = [];
  return {
    chrome,
    problems,
    async person(name, options = {}) {
      const context = await chrome.newContext({
        locale: 'ru-RU',
        timezoneId: 'Europe/Chisinau',
        viewport: { width: 1440, height: 900 },
        ...options,
      });
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      page.on('pageerror', (error) => problems.push(`${name}: ${error.message}`));
      page.on('console', (message) => {
        // A refused request is reported by the screen itself.
        if (message.type() === 'error' && !/Failed to load resource/.test(message.text()))
          problems.push(`${name}: ${message.text()}`);
      });
      page.on('response', async (response) => {
        if (response.status() >= 500)
          problems.push(`${name}: ${response.url()} ${await response.text().catch(() => '')}`);
      });
      const device = await context.newCDPSession(page);
      await device.send('WebAuthn.enable');
      await device.send('WebAuthn.addVirtualAuthenticator', {
        options: {
          protocol: 'ctap2',
          transport: 'internal',
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      });
      return page;
    },
  };
}

export async function signIn(page, origin, { email, password }, { key = 'none' } = {}) {
  await page.goto(origin);
  await page.getByLabel('Почта').fill(email);
  await page.getByLabel('Пароль').fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  if (key === 'none') return;
  if (key === 'first')
    await page.getByRole('button', { name: 'Я вхожу впервые, ключа ещё нет' }).click();
  await page
    .getByRole('button', { name: key === 'first' ? 'Создать ключ' : 'Войти с ключом' })
    .click();
}
