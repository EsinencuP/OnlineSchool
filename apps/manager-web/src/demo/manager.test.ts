import { describe, expect, it } from 'vitest';
import { checkedServer } from './contract';
import { managerRoutes } from './manager';
import { uid } from './world';

const NOW = new Date('2026-12-25T15:00:00Z');
const open = () => checkedServer('manager', managerRoutes, NOW);

describe('the manager side of the demo answers like the API', () => {
  it('serves every read', () => {
    const { call, world } = open();
    const pupil = world.pupils[0]!.id;
    const params: Record<string, string> = {
      'GET /pupil-subjects': `?studentId=${pupil}`,
      'GET /manager/contacts': `?studentId=${pupil}`,
      'GET /manager/schedule': '?from=2026-12-21T00:00:00Z&to=2026-12-28T00:00:00Z',
      'GET /manager/options': `?studentId=${pupil}`,
    };
    for (const key of Object.keys(managerRoutes)) {
      const [method, path = ''] = key.split(' ');
      if (method === 'GET' && !path.includes(':')) call('GET', path + (params[key] ?? ''));
    }
    for (const lead of call('GET', '/manager/leads').items)
      call('GET', `/manager/leads/${lead.leadId}`);
    call('GET', `/manager/leads/${uid(9, 4)}/teacher-candidates?days=14`);
    for (const task of call('GET', '/manager/tasks').items)
      call('GET', `/manager/tasks/${task.taskId}`);
    for (const { studentId } of call('GET', '/manager/students').items) {
      call('GET', `/manager/students/${studentId}`);
      call('GET', `/manager/students/${studentId}/subscriptions`);
      call('GET', `/students/${studentId}/representatives`);
      call('GET', `/pupils/${studentId}/archive`);
      call('GET', `/pupil-subjects?studentId=${studentId}`);
    }
    call('GET', `/purchases/${call('GET', '/purchases').items[0].id}`);
    call('GET', `/manager/teachers/${world.teachers[0]!.id}/availability`);
  });

  it('opens paid lessons once the receipt is checked, and only once', () => {
    const { call, world } = open();
    const [receipt] = call('GET', '/family-receipts?state=CHECKING').items;
    const purchase = () => call('GET', `/purchases/${receipt.allocations[0].purchaseId}`);
    const plan = () => world.plans.find((x) => x.enrollmentId === purchase().enrollmentId)!;
    const before = plan().remaining;
    expect(purchase()).toMatchObject({ state: 'CHECKING', opened: 0 });
    call('POST', `/family-receipts/${receipt.id}/verify`);
    expect(purchase()).toMatchObject({ state: 'PAID', opened: purchase().lessons, due: '0.00' });
    expect(plan().remaining).toBe(before + purchase().lessons);
    call('POST', `/family-receipts/${receipt.id}/verify`, undefined, 409);
  });

  it('keeps the lessons closed while a receipt has a question', () => {
    const { call } = open();
    const [receipt] = call('GET', '/family-receipts?state=CHECKING').items;
    call('POST', `/family-receipts/${receipt.id}/question`, {
      kind: 'FAKE',
      note: 'Странный шрифт',
    });
    call('POST', `/family-receipts/${receipt.id}/verify`, undefined, 409);
    const answer = { result: 'CLEARED', note: 'Всё верно' };
    call('POST', `/family-receipts/${receipt.id}/question/answer`, answer, 403);
  });

  it('leads a family from the call to paid lessons', () => {
    const { call } = open();
    const id = uid(9, 1);
    const step = (path: string, body: object) =>
      call('POST', `/manager/leads/${id}/${path}`, {
        version: call('GET', `/manager/leads/${id}`).version,
        ...body,
      });
    expect(step('claim', {}).stage).toBe('IN_PROGRESS');
    const { candidates } = call('GET', `/manager/leads/${id}/teacher-candidates?days=14`);
    const [teacher] = candidates;
    const startsAt = teacher.trialSlots[0].startsAt;
    expect(step('trial', { teacherId: teacher.teacherId, startsAt }).stage).toBe('TRIAL');
    call('POST', `/manager/leads/${id}/transition`, { version: 3, to: 'AWAITING_PAYMENT' }, 409);
    expect(step('lose', { reason: 'PRICE' })).toMatchObject({
      stage: 'LOST',
      trial: { outcome: 'CANCELLED' },
    });
  });

  it('asks for an exception when the pupil moves a lesson less than a day ahead', () => {
    const { call, world } = open();
    const soon = world.lessons.find(
      (x) =>
        x.pupilId === world.me.student &&
        x.status === 'SCHEDULED' &&
        x.startsAt > NOW.toISOString(),
    )!;
    const body = { newStartsAt: '2026-12-29T10:00:00.000Z', reason: 'Болезнь' };
    const path = `/manager/lessons/${soon.id}/reschedule`;
    call('POST', path, body, 409);
    expect(call('POST', path, { ...body, overrideLateRule: true }).requiresApproval).toBe(true);
    expect(call('POST', path, { ...body, initiator: 'TEACHER' }).startsAt).toBe(body.newStartsAt);
  });

  it('shows the manager only own families', () => {
    const { call, world } = open();
    const stranger = world.pupils.find((x) => x.managerId !== world.me.manager)!;
    call('GET', `/manager/students/${stranger.id}`, undefined, 404);
    const names = call('GET', '/manager/students?limit=100').items.map(
      (x: { fullName: string }) => x.fullName,
    );
    expect(names).not.toContain(stranger.name);
  });
});
