import { describe, expect, it } from 'vitest';
import { bani, monthParts } from '../app/commission';
import { checkedServer } from './contract';
import { directorRoutes } from './director';
import { familyRoutes } from './families';

const NOW = new Date('2026-12-25T15:00:00Z');
const open = () => checkedServer('director', { ...familyRoutes, ...directorRoutes }, NOW);
const month = (call: ReturnType<typeof open>['call'], teacherId: string, name = '2026-12') =>
  call('GET', `/director/commission?teacherId=${teacherId}&month=${name}`);

describe('the director side of the demo answers like the API', () => {
  it('serves every read', () => {
    const { call, world } = open();
    const params: Record<string, string> = {
      'GET /director/commission': `?teacherId=${world.teachers[1]!.id}&month=2026-11`,
    };
    for (const key of Object.keys(directorRoutes)) {
      const [method, path = ''] = key.split(' ');
      if (method === 'GET' && !path.includes(':')) call('GET', path + (params[key] ?? ''));
    }
    for (const x of call('GET', '/director/staff').items) {
      call('GET', `/director/staff/${x.kind}/${x.id}`);
      call('GET', `/director/staff/${x.kind}/${x.id}/access`);
      if (x.kind === 'TEACHER') call('GET', `/teachers/${x.id}/onboarding`);
    }
    const { items } = call('GET', '/director/decisions');
    expect(new Set(items.map((x: { kind: string }) => x.kind)).size).toBe(3);
    for (const x of items) call('GET', `/director/decisions/${x.kind}/${x.id}`);
    for (const x of call('GET', '/director/periods').items)
      call('GET', `/director/periods/${x.id}/disputes`);
    const { items: lessons } = call('GET', '/director/finance/unresolved');
    expect(lessons).toHaveLength(1);
    call('GET', `/director/lessons/${lessons[0].id}/outcome-dispute`);
  });

  it('gives a disputed lesson back to the family and takes its commission off', () => {
    const { call, world } = open();
    const { items } = call('GET', '/director/decisions?kind=DISPUTE');
    const { id, facts } = call('GET', `/director/decisions/DISPUTE/${items[0].id}`);
    const lesson = world.lessons.find((x) => x.id === facts.lessonId)!;
    const plan = world.plans.find((x) => x.enrollmentId === lesson.enrollmentId)!;
    const left = plan.remaining;
    const before = month(call, lesson.teacherId);
    call('POST', `/director/disputes/${id}/approve`, { version: facts.taskVersion + 1 }, 409);
    call('POST', `/director/disputes/${id}/approve`, { version: facts.taskVersion });
    expect(plan.remaining).toBe(left + 1);
    const after = month(call, lesson.teacherId);
    expect(after.charged).toBe(before.charged);
    expect(Number(after.total)).toBeLessThan(Number(before.total));
    // A returned lesson is worth nothing: the teacher keeps neither its price nor its share.
    const [was, now] = [monthParts(before)!, monthParts(after)!];
    const line = before.lines.find((x: { reversed: boolean; id: string }) =>
      after.lines.some((y: { reversed: boolean; id: string }) => y.id === x.id && y.reversed),
    );
    expect(now.count).toBe(was.count - 1);
    expect(was.worth - now.worth).toBe(bani(line.price));
    expect(was.kept - now.kept).toBe(bani(line.price) - bani(line.amount));
    expect(call('GET', '/director/me').pending.dispute).toBe(items.length - 1);
  });

  it('agrees to a late move once, and the request goes away', () => {
    const { call } = open();
    const [x] = call('GET', '/director/decisions?kind=SCHEDULE_EXCEPTION').items;
    call('POST', `/director/schedule-exceptions/${x.id}/approve`, {});
    call('POST', `/director/schedule-exceptions/${x.id}/approve`, {}, 409);
    expect(call('GET', '/director/decisions?kind=SCHEDULE_EXCEPTION').items).toHaveLength(0);
  });

  it('counts the commission by the points of the teacher and corrects it by a new record', () => {
    const { call, world } = open();
    const { id } = world.teachers[0]!;
    const first = month(call, id);
    const line = first.lines[0];
    expect(Number(line.share)).toBe(200 + 5 * line.points);
    expect(Number(line.charged)).toBe(Number(line.price) - Number(line.share));
    const amount = (Number(line.amount) - 40).toFixed(2);
    call('POST', `/director/commission/${line.id}/correct`, { amount: '350.00', reason: 'x' }, 422);
    const fixed = call('POST', `/director/commission/${line.id}/correct`, {
      amount,
      reason: 'Урок шёл полчаса',
    });
    expect(fixed.charged).toBe(first.charged);
    expect(Number(fixed.total)).toBe(Number(first.total) - 40);
    const { eligibleMonths, activeStudents, points } = first.points;
    const body = { month: '2026-12', activeStudents, reason: 'Стаж посчитан неверно' };
    call('POST', `/director/teachers/${id}/points`, { ...body, eligibleMonths }, 422);
    call('POST', `/director/teachers/${id}/points`, {
      ...body,
      eligibleMonths: eligibleMonths + 2,
    });
    const later = month(call, id);
    expect(later.points.points).toBe(points + 1);
    // The first sum of every lesson stays, the difference is a correction.
    expect(later.charged).toBe(first.charged);
    expect(Number(later.total)).toBeLessThan(Number(fixed.total));
  });

  it('decides what happened at a disputed lesson', () => {
    const { call, world } = open();
    const [x] = call('GET', '/director/finance/unresolved').items;
    const { reportId } = call('GET', `/director/lessons/${x.id}/outcome-dispute`);
    call('POST', `/director/lessons/${x.id}/outcome-dispute/resolve`, {
      reportId,
      result: 'NOT_CONDUCTED',
      cause: 'OTHER',
      evidenceReference: 'Журнал Meet',
      reason: 'Связи не было у обеих сторон',
    });
    expect(world.lessons.find((l) => l.id === x.id)!.status).toBe('CANCELLED');
    expect(call('GET', '/director/finance/unresolved').items).toHaveLength(0);
  });

  it('closes a finished month and refuses the current one', () => {
    const { call } = open();
    const [current, last] = call('GET', '/director/periods').items;
    call('POST', `/director/periods/${current.id}/close`, {}, 409);
    const { revision, total } = call('GET', `/director/periods/${last.id}/disputes`);
    const done = call(
      'POST',
      `/director/periods/${last.id}/close`,
      total ? { disputesRevision: revision } : {},
    );
    expect(done.closedAt).not.toBeNull();
  });

  it('hands a whole portfolio over before a manager can leave', () => {
    const { call, world } = open();
    const [, from, to] = world.managers;
    const leave = `/director/staff/MANAGER/${from!.id}/deactivate`;
    call('POST', leave, { reason: 'Уходит из академии' }, 409);
    const moved = call('POST', `/director/staff/MANAGER/${from!.id}/portfolio`, {
      managerId: to!.id,
    });
    expect(moved.students).toBeGreaterThan(0);
    call('POST', leave, { reason: 'Уходит из академии' });
    expect(call('GET', '/director/staff?active=false').items).toHaveLength(1);
  });

  it('admits a teacher only when every paper is checked', () => {
    const { call } = open();
    const x = call('GET', '/director/staff?search=Чеботарь').items[0];
    const { executorStatuses, requisites } = call('GET', `/teachers/${x.id}/onboarding`);
    const base = `/director/teachers/${x.id}`;
    call('POST', `${base}/admission`, { note: 'Документы в порядке' }, 409);
    const ok = { decision: 'VERIFIED' };
    call('POST', `${base}/executor-statuses/${executorStatuses[0].id}/decision`, ok);
    call('POST', `${base}/requisites/${requisites[0].id}/decision`, ok);
    expect(call('GET', `/teachers/${x.id}/onboarding`).missing).toEqual(['CONTRACT']);
  });

  it('keeps old prices when a new one is published', () => {
    const { call } = open();
    const [x] = call('GET', '/director/sale-conditions').items;
    const body = {
      code: x.code,
      expectedVersion: x.version,
      category: x.category,
      lessonCount: x.lessonCount,
      durationDays: 60,
      priceBeforeDiscount: String(x.lessonCount * 360),
      discount: '0',
      basis: 'Новый учебный год',
    };
    const made = call('POST', '/director/sale-conditions/publish', body);
    expect(made).toMatchObject({ version: x.version + 1, unitPrice: '360.00' });
    call('POST', '/director/sale-conditions/publish', body, 409);
  });
});
