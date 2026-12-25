import assert from 'node:assert/strict';
import { test } from '../../../../tests/support/test-harness.mjs';
import { client, DAY, iso, live, pool, QA } from './live.mjs';

const { good, refused } = live();
const week = (closes) => [1, 2, 3, 4, 5].map((day) => ({ day, opens: '09:00', closes }));

test('working hours start on their date and never change the past', async () => {
  assert.deepEqual((await good('teacher', 'GET', 'academy')).hours, []);
  const path = 'director/academy-hours';
  const basis = 'Decision of the director';
  await refused(403, undefined, 'manager', 'POST', path, { days: week('20:00'), basis });
  const now = await good('director', 'POST', path, { days: week('20:00'), basis });
  assert.equal(now.status, 'ACTIVE');
  const later = await good('director', 'POST', path, {
    days: week('18:00'),
    validFrom: iso(Date.now() + 10 * DAY),
    basis,
  });
  assert.equal(later.status, 'SCHEDULED');
  await refused(422, 'SETTING_DATE_IN_PAST', 'director', 'POST', path, {
    days: week('18:00'),
    validFrom: iso(Date.now() - DAY),
    basis,
  });
  await refused(422, 'WORKING_HOURS_INVALID', 'director', 'POST', path, {
    days: week('08:00'),
    basis,
  });
  const today = await good('teacher', 'GET', 'academy');
  assert.deepEqual([today.hours.length, today.hours[0].closes], [5, '20:00']);
  assert.equal((await good('director', 'GET', path)).items.length, 2);
  await assert.rejects(pool.query("UPDATE academy_hours SET basis='Rewritten later'"));
});

test('a closed subject keeps its pupils and takes no new ones', async () => {
  const { items } = await good('manager', 'GET', 'subjects');
  const math = items.find((x) => x.id === QA.subject);
  assert.ok(math.pupils >= 1 && math.closedAt === null);
  const path = `director/subjects/${QA.subject}/state`;
  await refused(403, undefined, 'manager', 'POST', path, { open: false });
  const closed = await good('director', 'POST', path, { open: false });
  assert.ok(closed.closedAt);
  assert.equal(closed.pupils, math.pupils);
  await refused(409, 'SUBJECT_STATE_UNCHANGED', 'director', 'POST', path, { open: false });
  assert.equal((await good('director', 'POST', path, { open: true })).closedAt, null);
});

test('a new price waits for its date and can be withdrawn before it starts', async () => {
  const price = (list, version, extra = {}) => ({
    code: 'SCHEDULED',
    expectedVersion: version,
    category: 'SCHOOL_EDUCATION',
    lessonCount: 8,
    durationDays: 30,
    priceBeforeDiscount: list,
    discount: '0.00',
    basis: 'Approved price list',
    ...extra,
  });
  const publish = (body) => good('director', 'POST', 'director/sale-conditions/publish', body);
  const first = await publish(price('2800.00', 0));
  const starts = iso(Date.now() + 20 * DAY);
  const second = await publish(price('2960.00', 1, { validFrom: starts }));
  assert.deepEqual([second.status, second.validFrom], ['SCHEDULED', starts]);
  const active = await client.saleCondition.findUniqueOrThrow({ where: { id: first.id } });
  assert.equal(active.valid_to.toISOString(), starts, 'the current price works until then');
  assert.equal(active.price.toFixed(2), '2800.00');

  await good('director', 'POST', `director/sale-conditions/${second.id}/retire`, {
    basis: 'A mistake in the price',
  });
  const third = await publish(price('2880.00', 2));
  assert.equal(third.status, 'SCHEDULED');
  assert.ok(third.validFrom > starts, 'no overlap with the closed price');
  await refused(
    422,
    'SETTING_DATE_IN_PAST',
    'director',
    'POST',
    'director/sale-conditions/publish',
    {
      ...price('2500.00', 0, { validFrom: iso(Date.now() - DAY) }),
      code: 'PAST',
    },
  );
});
