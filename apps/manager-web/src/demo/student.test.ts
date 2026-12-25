import { describe, expect, it } from 'vitest';
import { checkedServer } from './contract';
import { studentRoutes } from './student';

const open = () => checkedServer('student', studentRoutes, new Date('2026-12-25T15:00:00Z'));

describe('the pupil side of the demo answers like the API', () => {
  it('serves every read', () => {
    const { call, world } = open();
    for (const key of Object.keys(studentRoutes)) {
      const [method, path = ''] = key.split(' ');
      if (method === 'GET' && !path.includes(':')) call('GET', path);
    }
    const { items: homework } = call('GET', '/student/homework');
    call('GET', `/student/homework/${homework[0].homeworkId}`);
    const { items: lessons } = call('GET', '/student/lessons/upcoming');
    call('GET', `/student/lessons/${lessons[0].lessonId}`);
    call('GET', `/student/lessons/${lessons[0].lessonId}/requests/${lessons[0].lessonId}`);
    const { items: reports } = call('GET', '/student/reports');
    call('GET', `/student/reports/${reports[0].reportId}`);
    for (const plan of world.plans.slice(0, 3)) {
      call('GET', `/student/subscription?subscriptionId=${plan.id}`);
      call('GET', `/student/subscription/ledger?subscriptionId=${plan.id}`);
    }
  });

  it('shows the pupil only own lessons and hides the link until it may be used', () => {
    const { call, world } = open();
    const { items } = call('GET', '/student/lessons/upcoming');
    const own = new Set(
      world.lessons.filter((x) => x.pupilId === world.me.student).map((x) => x.id),
    );
    expect(items.every((x: { lessonId: string }) => own.has(x.lessonId))).toBe(true);
    expect(
      items.every((x: { canJoin: boolean; meetLink: string | null }) => x.canJoin || !x.meetLink),
    ).toBe(true);
  });

  it('counts the balance of a subject the same way in the period, its history and the past lessons', () => {
    const { call, world } = open();
    for (const plan of world.plans.filter((x) =>
      world.enrollments.some((e) => e.id === x.enrollmentId && e.pupilId === world.me.student),
    )) {
      const { items } = call('GET', `/student/subscription/ledger?subscriptionId=${plan.id}`);
      const charged = items.filter((x: { type: string }) => x.type === 'DEDUCTION');
      expect(charged).toHaveLength(plan.total - plan.remaining);
      if (charged.length) expect(charged[0].balanceAfter).toBe(String(plan.remaining));
    }
  });

  it('moves a submitted homework to the teacher and refuses the second submission', () => {
    const { call } = open();
    const id = call('GET', '/student/homework?status=NOT_SUBMITTED').items[0].homeworkId;
    call('POST', `/student/homework/${id}/submit`, { content: 'Готово' });
    expect(call('GET', `/student/homework/${id}`).status).toBe('SUBMITTED');
    call('POST', `/student/homework/${id}/submit`, { content: 'Ещё раз' }, 409);
  });
});
