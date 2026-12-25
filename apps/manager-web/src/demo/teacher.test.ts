import { describe, expect, it } from 'vitest';
import { checkedServer } from './contract';
import { studentRoutes } from './student';
import { teacherRoutes } from './teacher';

const NOW = new Date('2026-12-25T15:00:00Z');
const open = (now = NOW) =>
  checkedServer('teacher', { ...studentRoutes, ...teacherRoutes }, new Date(now));

describe('the teacher side of the demo answers like the API', () => {
  it('serves every read', () => {
    const { call } = open();
    for (const key of Object.keys(teacherRoutes)) {
      const [method, path = ''] = key.split(' ');
      if (method === 'GET' && !path.includes(':')) call('GET', path);
    }
    for (const { enrollmentId } of call('GET', '/teacher/enrollments').items) {
      const base = `/teacher/enrollments/${enrollmentId}`;
      call('GET', `${base}/overview`);
      call('GET', `${base}/goals`);
      call('GET', `${base}/materials`);
      const { skills } = call('GET', `${base}/skills`);
      call('GET', `${base}/skills/${skills[0].skillId}/history`);
    }
    for (const { lessonId } of call('GET', '/teacher/journal?limit=50').items)
      call('GET', `/teacher/lessons/${lessonId}`);
    for (const { deliveryId } of call('GET', '/teacher/homework').items)
      call('GET', `/teacher/homework/${deliveryId}`);
    for (const { checkpointId } of call('GET', '/teacher/checkpoints?limit=50').items)
      call('GET', `/teacher/checkpoints/${checkpointId}`);
    for (const month of ['2026-10', '2026-11', '2026-12', '2027-01'])
      call('GET', `/teacher/commission?month=${month}`);
    const { items: contracts } = call('GET', '/teacher/contracts');
    call('GET', `/teacher/contracts/${contracts[0].id}/document`);
    const { rules } = call('GET', '/teacher/onboarding');
    call('GET', `/teacher/onboarding/rules/${rules[0].revisionId}/document`);
  });

  it('starts a lesson only in its hour and opens the room of the pair', () => {
    // The lesson of the hour ends when the next one of the teacher begins.
    const now = '2026-12-25T15:50:00.000Z';
    const { call, world } = open(new Date(now));
    const own = world.lessons.filter((x) => x.teacherId === world.me.teacher);
    const later = own.find((x) => x.startsAt > now)!;
    call('POST', `/lessons/${later.id}/start`, {}, 422);
    const running = own.find((x) => x.startsAt <= now && x.endsAt > now)!;
    const first = call('POST', `/lessons/${running.id}/start`, {});
    expect(call('POST', `/lessons/${running.id}/start`, {})).toEqual(first);
    const room = call('GET', `/teacher/assignments/${first.teaching_assignment_id}/meet`);
    expect(room.published.meetLink).toBe(running.meetLink);
    const card = call('GET', `/teacher/lessons/${running.id}`);
    expect(card).toMatchObject({ canReport: false, actualStartedAt: first.actual_start_at });
  });

  it('keeps the actual start, takes the result once the lesson is over and sends it to the office', () => {
    const { call, world } = open();
    const lesson = world.lessons.find(
      (x) =>
        x.teacherId === world.me.teacher &&
        x.status === 'SCHEDULED' &&
        x.endsAt < NOW.toISOString(),
    )!;
    const url = `/lessons/${lesson.id}/outcome`;
    const done = {
      result: 'CONDUCTED',
      actualStartedAt: lesson.startsAt,
      durationMin: 60,
      note: 'Повторили подобие треугольников.',
    };
    call('POST', url, { ...done, studentNoShow: true }, 422);
    call('POST', url, { result: 'CONDUCTED', note: 'Без времени' }, 400);
    call('POST', url, done);
    const card = call('GET', `/teacher/lessons/${lesson.id}`);
    expect(card.state).toBe('AWAITING_CONFIRMATION');
    expect(card.reports[0]).toMatchObject({ current: true, note: done.note });
    // A mistake is corrected by a new version until the manager confirms.
    call('POST', url, { result: 'NOT_CONDUCTED', studentNoShow: true, note: 'Ждали 15 минут.' });
    expect(call('GET', `/teacher/lessons/${lesson.id}`).reports).toHaveLength(2);
  });

  it('shows an assessment, a review and a material to the pupil', () => {
    const { call, world } = open();
    const enrollment = world.enrollments[0]!;
    const base = `/teacher/enrollments/${enrollment.id}`;
    const skill = call('GET', `${base}/skills`).skills.find(
      (x: { status: string }) => x.status === 'PRACTICING',
    );
    const url = `${base}/skills/${skill.skillId}/assessments`;
    call('POST', url, { level: 'PRACTICING', basis: 'Без изменений' }, 409);
    call('POST', url, {
      level: 'APPLYING',
      basis: 'Решает без подсказок',
      publicComment: 'Отлично',
    });
    const shown = call('GET', '/student/skills')
      .flatMap((x: { skills: { skillId: string; status: string }[] }) => x.skills)
      .find((x: { skillId: string }) => x.skillId === skill.skillId);
    expect(shown.status).toBe('APPLYING');

    const file = call('GET', '/teacher/materials').items.find(
      (x: { fileName: string }) => x.fileName === 'Проценты в задачах.pdf',
    );
    const share = { enrollmentId: enrollment.id, canDownload: true };
    const { id } = call('POST', `/teacher/materials/${file.fileId}/grants`, share);
    call('POST', `/teacher/materials/${file.fileId}/grants`, share, 409);
    const seen = () =>
      call('GET', '/student/materials').items.some(
        (x: { fileId: string }) => x.fileId === file.fileId,
      );
    expect(seen()).toBe(true);
    call('DELETE', `/teacher/materials/grants/${id}`);
    expect(seen()).toBe(false);
    call('DELETE', `/teacher/materials/grants/${id}`, undefined, 409);
  });

  it('gives homework to several pupils and reviews only the latest answer', () => {
    const { call, world } = open();
    const enrollmentIds = [world.enrollments[0]!.id, world.enrollments[3]!.id];
    const body = { title: 'Лист 7', description: 'Номера 1-5', enrollmentIds };
    call('POST', '/teacher/homework', { ...body, dueAt: '2026-12-24T10:00:00Z' }, 422);
    expect(call('POST', '/teacher/homework', body).deliveries).toHaveLength(2);
    const work = call('GET', '/teacher/homework?state=AWAITING_REVIEW').items[0];
    const url = `/teacher/homework/${work.deliveryId}`;
    const { submissionId } = call('GET', url).submissions[0];
    call('POST', `${url}/review`, { submissionId, result: 'NEEDS_REVISION' }, 422);
    call('POST', `${url}/review`, { submissionId, result: 'ACCEPTED', comment: 'Всё верно' });
    call('POST', `${url}/review`, { submissionId, result: 'ACCEPTED' }, 409);
  });

  it('closes a skill review and publishes a report only from a draft', () => {
    const { call, world } = open();
    const { items } = call('GET', '/teacher/checkpoints?limit=50');
    const review = items.find(
      (x: { type: string; state: string }) => x.type === 'LESSON_4' && x.state === 'PENDING',
    );
    const url = `/teacher/checkpoints/${review.checkpointId}`;
    call('POST', `${url}/report/publish`, undefined, 409);
    call('POST', `${url}/complete`, { teacherSummary: 'Хорошая динамика' });
    call('POST', `${url}/complete`, { teacherSummary: 'Хорошая динамика' }, 409);
    expect(call('GET', url)).toMatchObject({ state: 'COMPLETED' });

    const point = world.checkpoints.find(
      (x) => x.type === 'LESSON_8' && x.enrollmentId === world.enrollments[0]!.id,
    )!;
    point.report = null;
    const report = `/teacher/checkpoints/${point.id}/report`;
    call('POST', `${report}/publish`, undefined, 409);
    const text = {
      achievements: 'А',
      growthAreas: 'Б',
      recommendations: 'В',
      teacherSignature: 'Е',
    };
    call('POST', report, text);
    call('POST', `${report}/publish`);
    call('POST', report, text, 409);
  });

  it('adds free hours only where there is no lesson and passes a schedule request on', () => {
    const { call, world } = open();
    const lesson = world.lessons.find(
      (x) => x.teacherId === world.me.teacher && x.enrollmentId && x.startsAt > '2026-12-27',
    )!;
    const window = { startsAt: lesson.startsAt, endsAt: lesson.endsAt };
    call('POST', '/teacher-availability', window, 409);
    call(
      'POST',
      '/teacher-availability',
      { startsAt: '2026-12-20T10:00:00Z', endsAt: '2026-12-20T11:00:00Z' },
      422,
    );
    const free = { startsAt: '2026-12-27T08:00:00.000Z', endsAt: '2026-12-27T10:00:00.000Z' };
    const { id } = call('POST', '/teacher-availability', free);
    call('POST', '/teacher-availability', { availabilityId: id, cancel: true });
    call('POST', '/schedule-requests', { reason: 'Без урока' }, 400);
    call('POST', '/schedule-requests', {
      lessonId: lesson.id,
      reason: 'Прошу перенести на вечер.',
    });
    expect(call('GET', '/teacher/schedule-requests?status=PENDING').items).toHaveLength(1);
  });

  it('counts the commission from the lessons of the month', () => {
    const { call } = open();
    const month = call('GET', '/teacher/commission?month=2026-12');
    const sum = month.lines.reduce(
      (all: number, x: { amount: string }) => all + Number(x.amount),
      0,
    );
    expect(Number(month.total)).toBe(sum);
    for (const x of month.lines) expect(Number(x.price) - Number(x.share)).toBe(Number(x.charged));
  });

  it('marks notifications read and changes only the phone of the profile', () => {
    const { call } = open();
    const { items } = call('GET', '/teacher/notifications?state=UNREAD');
    expect(call('POST', '/teacher/notifications/read', { keys: [items[0].key] }).marked).toBe(1);
    call('POST', '/teacher/notifications/read-all');
    expect(call('GET', '/teacher/notifications/summary').unreadCount).toBe(0);
    call('PATCH', '/teacher/profile', { phone: '123' }, 400);
    call('PATCH', '/teacher/profile', { phone: '+37360000299' });
    expect(call('GET', '/teacher/profile').phone).toBe('+37360000299');
    const upload = call('POST', '/teacher/materials/uploads', {
      fileName: 'Лист.pdf',
      fileSizeBytes: 1000,
      mimeType: 'application/pdf',
    });
    call('POST', `/teacher/materials/${upload.id}/confirm`);
    call('POST', '/teacher/onboarding/executor-status', { legalForm: 'ИП', activity: 'Уроки' });
    call(
      'POST',
      '/teacher/onboarding/executor-status',
      { legalForm: 'ИП', activity: 'Уроки' },
      409,
    );
    call('POST', '/teacher/onboarding/requisites', {
      beneficiaryName: 'Елена Морозан',
      accountNumber: 'MD000000000000000000DEMO',
      bankName: 'Демо',
    });
  });
});
