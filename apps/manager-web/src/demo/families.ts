import type {
  ContractDto,
  FamilyReceiptDto,
  IssuedDocumentDto,
  PupilArchiveDto,
  PupilSubjectDto,
  PurchaseDto,
} from '@online-school/api-contracts';
import {
  bani,
  CURRENCY,
  dayOf,
  isOpen,
  LESSON_PRICE,
  managerName,
  money,
  newTask,
  office,
  openLessons,
  paidFor,
  priceOf,
  receiptsOf,
  receiptState,
  type Office,
  type Purchase,
  type Receipt,
  without,
} from './office';
import { demoFile, notFound, pageOf, refuse, UPLOAD_HOST, type Call, type Routes } from './server';
import { byId, DAY, HOUR, nextId, uid, type Enrollment, type World } from './world';

/** Papers, purchases, receipts and subjects of families: one set of answers for both offices. */

const directorHere = (call: Call) => call.role === 'director';
export const author = ({ world, role }: Call) =>
  role === 'director' ? world.directorName : managerName(world, world.me.manager);
/** A manager works only with own families; the director sees all of them. */
export const pupilsOf = (call: Call) =>
  directorHere(call)
    ? call.world.pupils
    : call.world.pupils.filter((x) => x.managerId === call.world.me.manager);
export const pupilHere = (call: Call, id: string) => byId(pupilsOf(call), id) ?? notFound();
const named = (x: { id: string; name: string }) => ({ id: x.id, name: x.name });
export const teacherOf = (world: World, id: string) => byId(world.teachers, id)!;
export const enrollmentsOf = (world: World, pupilId: string) =>
  world.enrollments.filter((x) => x.pupilId === pupilId);
export const planOf = (world: World, enrollmentId: string) =>
  world.plans.find((x) => x.enrollmentId === enrollmentId);
const accountEnd = (world: World, teacherId: string) =>
  String(3104 + 11 * world.teachers.findIndex((x) => x.id === teacherId));

export function receiptView(call: Call, x: Receipt): FamilyReceiptDto {
  const { world } = call;
  const own = office(world);
  const state = receiptState(x);
  const placed = x.allocations.reduce((sum, a) => sum + a.amount, 0);
  const payer = own.representatives.find((r) => r.representativeId === x.payerId)!;
  return {
    id: x.id,
    state,
    student: named(byId(world.pupils, x.pupilId)!),
    teacher: named(teacherOf(world, x.teacherId)),
    payer: { id: x.payerId, name: payer.fullName },
    amount: money(x.amount),
    currency: CURRENCY,
    paidOn: x.paidOn,
    bankOperationRef: x.bankOperationRef,
    beneficiaryName: teacherOf(world, x.teacherId).name,
    accountEnd: accountEnd(world, x.teacherId),
    registeredBy: x.registeredBy,
    registeredAt: x.registeredAt,
    verifiedBy: x.verifiedBy,
    verifiedAt: x.verifiedAt,
    rejectionReason: x.rejectedReason,
    allocations: x.allocations.map((a) => ({
      purchaseId: a.purchaseId,
      planCode: byId(own.purchases, a.purchaseId)!.planCode,
      amount: money(a.amount),
      counted: a.counted,
    })),
    unallocated: money(state === 'VERIFIED' ? x.amount - placed : 0),
    questions: x.questions,
    revocation: x.revocation,
    similar: own.receipts.filter(
      (r) =>
        r.id !== x.id &&
        !r.rejectedReason &&
        r.teacherId === x.teacherId &&
        r.amount === x.amount &&
        Math.abs(Date.parse(r.paidOn) - Date.parse(x.paidOn)) <= 3 * DAY,
    ).length,
  };
}

function purchaseState(own: Office, x: Purchase): PurchaseDto['state'] {
  const paid = paidFor(own, x);
  if (paid >= priceOf(x)) return 'PAID';
  if (x.closed) return 'CLOSED';
  if (x.opened && x.half) return 'HALF_OPEN';
  if (receiptsOf(own, x.id).some((r) => ['CHECKING', 'QUESTION'].includes(receiptState(r))))
    return 'CHECKING';
  return paid > 0 ? 'PARTLY_PAID' : 'AWAITING_PAYMENT';
}
/** The rest of the period belongs to the newest purchases: older lessons are used first. */
function remainingOf(world: World, x: Purchase) {
  let left = planOf(world, x.enrollmentId)?.remaining ?? 0;
  for (const p of office(world)
    .purchases.filter((o) => o.enrollmentId === x.enrollmentId)
    .reverse()) {
    const own = Math.min(left, p.opened);
    if (p.id === x.id) return own;
    left -= own;
  }
  return 0;
}
export function purchaseView(call: Call, x: Purchase): PurchaseDto {
  const { world, now } = call;
  const own = office(world);
  const enrollment = byId(world.enrollments, x.enrollmentId)!;
  const paid = paidFor(own, x);
  const due = Math.max(0, priceOf(x) - paid);
  const teacher = teacherOf(world, x.teacherId);
  return {
    id: x.id,
    state: purchaseState(own, x),
    student: named(byId(world.pupils, enrollment.pupilId)!),
    subject: named(byId(world.subjects, enrollment.subjectId)!),
    teacher: named(teacher),
    enrollmentId: x.enrollmentId,
    contractId: x.contractId,
    planCode: x.planCode,
    lessons: x.lessons,
    listLessonPrice: money(x.listLessonPrice),
    lessonPrice: money(x.lessonPrice),
    price: money(priceOf(x)),
    currency: CURRENCY,
    createdAt: x.createdAt,
    paid: money(paid),
    due: money(due),
    opened: x.opened,
    remaining: remainingOf(world, x),
    expiresAt: x.opened ? planOf(world, x.enrollmentId)!.validUntil : null,
    requisites: {
      beneficiaryName: teacher.name,
      accountNumber: `MD00DEMO00000000000${accountEnd(world, teacher.id)}`,
      bankName: 'Демо-банк',
    },
    half: x.half && { ...x.half, overdue: due > 0 && x.half.restDueOn < dayOf(now.toISOString()) },
    receipts: receiptsOf(own, x.id)
      .slice()
      .reverse()
      .map((r) => receiptView(call, r)),
  };
}
const purchasesHere = (call: Call) => {
  const pupils = new Set(pupilsOf(call).map((x) => x.id));
  return office(call.world)
    .purchases.filter((x) => pupils.has(byId(call.world.enrollments, x.enrollmentId)!.pupilId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};
const purchaseHere = (call: Call) => byId(purchasesHere(call), call.params.id!) ?? notFound();
const receiptsHere = (call: Call) => {
  const pupils = new Set(pupilsOf(call).map((x) => x.id));
  return office(call.world).receipts.filter((x) => pupils.has(x.pupilId));
};
const receiptHere = (call: Call) => byId(receiptsHere(call), call.params.id!) ?? notFound();
const openQuestion = (x: Receipt) => x.questions.find((q) => !q.resolvedAt);

const link = (name: string) => ({
  url: demoFile(name),
  expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
});

/** Future lessons of one subject that are still on the calendar. */
const booked = ({ world, now }: Call, enrollmentId: string) =>
  world.lessons.filter(
    (x) =>
      x.enrollmentId === enrollmentId &&
      x.status === 'SCHEDULED' &&
      Date.parse(x.startsAt) > now.getTime(),
  );
const subjectRecord = (world: World, enrollmentId: string) =>
  (office(world).subjects[enrollmentId] ??= { state: 'ACTIVE', endedAt: null, history: [] });
function subjectView(call: Call, x: Enrollment): PupilSubjectDto {
  const { world } = call;
  const record = office(world).subjects[x.id];
  return {
    enrollmentId: x.id,
    studentId: x.pupilId,
    subjectId: x.subjectId,
    subject: byId(world.subjects, x.subjectId)!.name,
    state: record?.state ?? 'ACTIVE',
    since: x.since,
    endedAt: record?.endedAt ?? null,
    remainingLessons: planOf(world, x.id)?.remaining ?? 0,
    bookedLessons: booked(call, x.id).length,
    teachers: office(world)
      .assignments.filter((a) => a.enrollmentId === x.id && !a.until)
      .map((a) => ({
        assignmentId: a.id,
        teacherId: a.teacherId,
        fullName: teacherOf(world, a.teacherId).name,
        since: a.since,
      })),
    history: record?.history ?? [],
  };
}
function subjectChange(kind: 'PAUSED' | 'FINISHED' | 'RETURNED') {
  return (call: Call) => {
    const { world, params, body, now } = call;
    const x = byId(world.enrollments, params.id!) ?? notFound();
    pupilHere(call, x.pupilId);
    const record = subjectRecord(world, x.id);
    if (kind === 'RETURNED' && record.state === 'ACTIVE') refuse(409, 'SUBJECT_ALREADY_ACTIVE');
    if (kind !== 'RETURNED' && record.state === 'ENDED') refuse(409, 'SUBJECT_ALREADY_FINISHED');
    const lessons = kind === 'RETURNED' ? [] : booked(call, x.id);
    if (lessons.length && !body.cancelLessons) refuse(409, 'SUBJECT_HAS_LESSONS');
    for (const lesson of lessons) lesson.status = 'CANCELLED';
    const at = now.toISOString();
    const remaining = planOf(world, x.id)?.remaining ?? 0;
    record.history.unshift({
      id: nextId(world),
      kind,
      reason: body.reason,
      at,
      author: author(call),
      returnOn: body.returnOn ?? null,
      remainingLessons: remaining,
      remainder: kind === 'FINISHED' && remaining ? (body.remainder ?? 'KEEP') : null,
      cancelledLessons: lessons.length,
    });
    record.state = kind === 'PAUSED' ? 'PAUSED' : kind === 'FINISHED' ? 'ENDED' : 'ACTIVE';
    record.endedAt = kind === 'FINISHED' ? at : null;
    const pupil = byId(world.pupils, x.pupilId)!;
    const remind = (title: string, text: string, dueAt: string) =>
      office(world).tasks.push(
        newTask(nextId(world), at, {
          type: 'GENERAL',
          title,
          text,
          managerId: pupil.managerId,
          pupilId: pupil.id,
          dueAt,
        }),
      );
    if (body.returnOn)
      remind(
        'Вернуть предмет',
        'Семья хотела вернуться к занятиям.',
        `${body.returnOn}T08:00:00.000Z`,
      );
    if (body.remainder === 'REFUND')
      remind(
        'Возврат семье',
        `Преподаватель возвращает оплату за занятия: ${remaining}.`,
        new Date(now.getTime() + 2 * DAY).toISOString(),
      );
    return subjectView(call, x);
  };
}

function archiveView(call: Call): PupilArchiveDto {
  const { world } = call;
  const pupil = pupilHere(call, call.params.studentId!);
  const own = office(world);
  const history = own.archive[pupil.id] ?? [];
  const blockers: PupilArchiveDto['blockers'] = [];
  const subjects = enrollmentsOf(world, pupil.id);
  if (subjects.some((x) => (own.subjects[x.id]?.state ?? 'ACTIVE') !== 'ENDED'))
    blockers.push('SUBJECTS');
  if (world.lessons.some((x) => x.pupilId === pupil.id && x.status === 'SCHEDULED'))
    blockers.push('LESSONS');
  if (
    own.receipts.some(
      (x) => x.pupilId === pupil.id && ['CHECKING', 'QUESTION'].includes(receiptState(x)),
    )
  )
    blockers.push('RECEIPTS');
  if (own.tasks.some((x) => x.pupilId === pupil.id && isOpen(x))) blockers.push('TASKS');
  if (
    own.leads.some((x) => x.pupilId === pupil.id && x.stage !== 'CONVERTED' && x.stage !== 'LOST')
  )
    blockers.push('LEAD');
  return {
    studentId: pupil.id,
    archivedAt: pupil.status === 'ARCHIVED' ? history[0]!.at : null,
    blockers: pupil.status === 'ARCHIVED' ? [] : blockers,
    history,
  };
}
const moveToArchive = (kind: 'ARCHIVED' | 'RESTORED') => (call: Call) => {
  const pupil = pupilHere(call, call.params.studentId!);
  if (kind === 'ARCHIVED' && archiveView(call).blockers.length)
    refuse(409, 'PUPIL_ARCHIVE_BLOCKED');
  const own = office(call.world);
  (own.archive[pupil.id] ??= []).unshift({
    id: nextId(call.world),
    kind,
    reason: call.body.reason,
    at: call.now.toISOString(),
    author: author(call),
  });
  pupil.status = kind === 'ARCHIVED' ? 'ARCHIVED' : 'EXPIRED';
  return archiveView(call);
};

const representativesOf = (call: Call, pupilId: string) => {
  const { contracts, representatives } = office(call.world);
  return representatives
    .filter((x) => x.pupilId === pupilId)
    .map((x) => ({
      ...without(x, 'pupilId'),
      openContracts: contracts.filter(
        (c) => c.representative?.id === x.representativeId && c.status !== 'ENDED',
      ).length,
    }));
};

function documentView(call: Call): IssuedDocumentDto {
  const { world, body, now } = call;
  const own = office(world);
  const x = byId(purchasesHere(call), body.purchaseId) ?? notFound();
  const view = purchaseView(call, x);
  const n = own.documents.length + 1;
  return {
    id: nextId(world),
    kind: body.kind,
    number: `2K-${new Date(now).getFullYear()}-${String(n).padStart(4, '0')}`,
    issuedAt: now.toISOString(),
    issuedBy: author(call),
    purchaseId: x.id,
    receiptId: body.receiptId ?? null,
    studentId: view.student.id,
    student: view.student.name,
    executor: view.teacher.name,
    subject: view.subject.name,
    price: view.price,
    paid: view.paid,
    currency: CURRENCY,
    validUntil: null,
    retainUntil: null,
    templateVersion: 1,
    files: ['ro', 'ru'],
  };
}

export const familyRoutes: Routes = {
  'GET /purchases': (call) => {
    const studentId = call.query.get('studentId');
    if (studentId) pupilHere(call, studentId);
    const items = purchasesHere(call)
      .filter(
        (x) => !studentId || byId(call.world.enrollments, x.enrollmentId)!.pupilId === studentId,
      )
      .map((x) => purchaseView(call, x))
      .filter((x) => call.query.get('scope') !== 'OPEN' || !['PAID', 'CLOSED'].includes(x.state));
    return pageOf(items, call.query);
  },
  'GET /purchases/plans': ({ world }) => ({
    items: office(world).sale.map((x) => ({
      id: x.id,
      code: x.code,
      lessons: x.lessons,
      lessonMinutes: 60,
      durationDays: 60,
      lessonPrice: money(x.lessonPrice),
      price: money(x.lessons * x.lessonPrice),
      currency: CURRENCY,
    })),
  }),
  'GET /purchases/:id': (call) => purchaseView(call, purchaseHere(call)),
  'POST /purchases': (call) => {
    const { world, body, now } = call;
    const own = office(world);
    const enrollment = byId(world.enrollments, body.enrollmentId) ?? notFound();
    pupilHere(call, enrollment.pupilId);
    const sale = byId(own.sale, body.planId) ?? notFound();
    if (
      !own.assignments.some(
        (a) => a.enrollmentId === enrollment.id && a.teacherId === body.teacherId && !a.until,
      )
    )
      refuse(409, 'TEACHER_NOT_ASSIGNED');
    const contract = own.contracts.find(
      (c) =>
        c.kind === 'TEACHER_FAMILY' &&
        c.status === 'ACTIVE' &&
        c.student?.id === enrollment.pupilId &&
        c.teacher?.id === body.teacherId,
    );
    if (!contract) return refuse(409, 'FAMILY_CONTRACT_REQUIRED');
    if (
      own.purchases.some(
        (x) =>
          x.enrollmentId === enrollment.id && !['PAID', 'CLOSED'].includes(purchaseState(own, x)),
      )
    )
      refuse(409, 'PURCHASE_ALREADY_OPEN');
    const x: Purchase = {
      id: nextId(world),
      enrollmentId: enrollment.id,
      teacherId: body.teacherId,
      contractId: contract.id,
      planCode: sale.code,
      lessons: sale.lessons,
      listLessonPrice: LESSON_PRICE,
      lessonPrice: sale.lessonPrice,
      createdAt: now.toISOString(),
      closed: false,
      opened: 0,
      half: null,
    };
    own.purchases.push(x);
    return purchaseView(call, x);
  },
  'POST /purchases/:id/close': (call) => {
    const x = purchaseHere(call);
    if (receiptsOf(office(call.world), x.id).some((r) => receiptState(r) !== 'REJECTED'))
      refuse(409, 'PURCHASE_HAS_MONEY');
    x.closed = true;
    return purchaseView(call, x);
  },
  'POST /purchases/:id/rest-date': (call) => {
    const x = purchaseHere(call);
    if (!x.half) return refuse(409, 'HALF_NOT_POSSIBLE');
    if (call.body.restDueOn < dayOf(call.now.toISOString())) refuse(422, 'REST_DATE_INVALID');
    x.half.restDueOn = call.body.restDueOn;
    return purchaseView(call, x);
  },
  'POST /purchases/:id/receipts': (call) => {
    const { world, body, now } = call;
    const own = office(world);
    const x = purchaseHere(call);
    if (!own.representatives.some((r) => r.representativeId === body.payerId && r.canSign))
      refuse(422, 'PAYER_NOT_VERIFIED');
    const ref = body.bankOperationRef ?? null;
    if (ref && own.receipts.some((r) => r.teacherId === x.teacherId && r.bankOperationRef === ref))
      refuse(409, 'RECEIPT_DUPLICATE');
    const amount = bani(body.amount);
    const receipt: Receipt = {
      id: nextId(world),
      pupilId: byId(world.enrollments, x.enrollmentId)!.pupilId,
      teacherId: x.teacherId,
      payerId: body.payerId,
      amount,
      paidOn: body.paidOn,
      bankOperationRef: ref,
      registeredBy: author(call),
      registeredAt: now.toISOString(),
      verifiedBy: null,
      verifiedAt: null,
      rejectedReason: null,
      allocations: [{ purchaseId: x.id, amount, counted: false }],
      questions: [],
      revocation: null,
    };
    own.receipts.push(receipt);
    return receiptView(call, receipt);
  },

  'GET /family-receipts': (call) => {
    const state = call.query.get('state');
    const studentId = call.query.get('studentId');
    // What waits longest goes first; the history starts with the newest.
    const waiting = state === 'CHECKING' || state === 'QUESTION';
    return pageOf(
      receiptsHere(call)
        .filter(
          (x) => (!state || receiptState(x) === state) && (!studentId || x.pupilId === studentId),
        )
        .sort((a, b) => (waiting ? 1 : -1) * a.registeredAt.localeCompare(b.registeredAt))
        .map((x) => receiptView(call, x)),
      call.query,
    );
  },
  'GET /family-receipts/:id/document': (call) =>
    link(`Квитанция ${receiptHere(call).bankOperationRef ?? ''}`),
  'POST /family-receipts/:id/verify': (call) => {
    const { world, now } = call;
    const own = office(world);
    const x = receiptHere(call);
    const state = receiptState(x);
    if (state === 'VERIFIED') refuse(409, 'RECEIPT_ALREADY_VERIFIED');
    if (state === 'REJECTED') refuse(409, 'RECEIPT_REJECTED');
    if (state === 'QUESTION') refuse(409, 'RECEIPT_HAS_QUESTION');
    const [place] = x.allocations;
    const purchase = byId(own.purchases, place!.purchaseId)!;
    const due = priceOf(purchase) - paidFor(own, purchase);
    x.verifiedAt = now.toISOString();
    x.verifiedBy = author(call);
    x.allocations = [{ ...place!, amount: Math.min(due, x.amount), counted: true }];
    openLessons(world, own, purchase, now);
    return receiptView(call, x);
  },
  'POST /family-receipts/:id/question': (call) => {
    const x = receiptHere(call);
    if (!['CHECKING', 'VERIFIED'].includes(receiptState(x))) refuse(409, 'RECEIPT_HAS_QUESTION');
    x.questions.push({
      id: nextId(call.world),
      kind: call.body.kind,
      note: call.body.note,
      openedBy: author(call),
      openedAt: call.now.toISOString(),
      directorRequired: ['FAKE', 'DISPUTE'].includes(call.body.kind) || Boolean(x.verifiedAt),
      resolvedAt: null,
      resolution: null,
    });
    return receiptView(call, x);
  },
  'POST /family-receipts/:id/question/escalate': (call) => {
    const x = receiptHere(call);
    const question = openQuestion(x) ?? refuse(409, 'RECEIPT_QUESTION_CLOSED');
    if (question.directorRequired) refuse(422, 'NO_CHANGES');
    question.directorRequired = true;
    return receiptView(call, x);
  },
  'POST /family-receipts/:id/question/answer': (call) => {
    const x = receiptHere(call);
    const question = openQuestion(x) ?? refuse(409, 'RECEIPT_QUESTION_CLOSED');
    if (question.directorRequired && !directorHere(call)) refuse(403, 'DIRECTOR_DECISION_REQUIRED');
    if (call.body.result === 'REJECTED' && x.verifiedAt) refuse(409, 'RECEIPT_REVOCATION_REQUIRED');
    question.resolvedAt = call.now.toISOString();
    question.resolution = call.body.note;
    if (call.body.result === 'REJECTED') x.rejectedReason = call.body.note;
    return receiptView(call, x);
  },
  'POST /family-receipts/:id/allocate': (call) => {
    const own = office(call.world);
    const x = receiptHere(call);
    const purchase = byId(own.purchases, call.body.purchaseId) ?? notFound();
    if (purchase.teacherId !== x.teacherId) refuse(409, 'RECEIPT_OTHER_TEACHER');
    const amount = bani(call.body.amount);
    if (amount > x.amount - x.allocations.reduce((sum, a) => sum + a.amount, 0))
      refuse(409, 'RECEIPT_REMAINDER_TOO_SMALL');
    x.allocations.push({ purchaseId: purchase.id, amount, counted: true });
    openLessons(call.world, own, purchase, call.now);
    return receiptView(call, x);
  },

  'GET /pupil-subjects': (call) => ({
    items: enrollmentsOf(call.world, pupilHere(call, call.query.get('studentId')!).id).map((x) =>
      subjectView(call, x),
    ),
  }),
  'POST /pupil-subjects/:id/pause': subjectChange('PAUSED'),
  'POST /pupil-subjects/:id/finish': subjectChange('FINISHED'),
  'POST /pupil-subjects/:id/return': subjectChange('RETURNED'),
  'GET /pupils/:studentId/archive': archiveView,
  'POST /pupils/:studentId/archive': moveToArchive('ARCHIVED'),
  'POST /pupils/:studentId/restore': moveToArchive('RESTORED'),

  'GET /students/:studentId/representatives': (call) => ({
    items: representativesOf(call, pupilHere(call, call.params.studentId!).id),
  }),
  'POST /students/:studentId/representatives': (call) => {
    const { world, body, now } = call;
    const pupil = pupilHere(call, call.params.studentId!);
    const all = office(world).representatives;
    let x = all.find((r) => r.pupilId === pupil.id && r.representativeId === body.representativeId);
    if (!x) {
      x = {
        id: nextId(world),
        pupilId: pupil.id,
        representativeId: nextId(world),
        fullName: body.fullName,
        phone: body.phone ?? null,
        email: body.email ?? null,
        role: body.role,
        verification: 'PENDING',
        canSign: false,
        basis: '',
        verifiedAt: null,
        verifiedBy: null,
        validFrom: now.toISOString(),
        validTo: null,
      };
      all.push(x);
    }
    Object.assign(x, {
      role: body.role,
      basis: body.basis,
      verification: 'VERIFIED',
      canSign: true,
      verifiedAt: now.toISOString(),
      verifiedBy: author(call),
    });
    return representativesOf(call, pupil.id).find((r) => r.id === x.id);
  },
  'POST /students/:studentId/representatives/:linkId/revoke': (call) => {
    const pupil = pupilHere(call, call.params.studentId!);
    const x = byId(office(call.world).representatives, call.params.linkId!) ?? notFound();
    const view = representativesOf(call, pupil.id).find((r) => r.id === x.id) ?? notFound();
    if (view.verification !== 'VERIFIED') refuse(409, 'REPRESENTATIVE_NOT_VERIFIED');
    Object.assign(x, {
      verification: 'REVOKED',
      canSign: false,
      validTo: call.now.toISOString(),
      basis: call.body.reason,
    });
    return representativesOf(call, pupil.id).find((r) => r.id === x.id);
  },

  'GET /contract-revisions': ({ world }) => ({ items: office(world).revisions }),
  'GET /contracts': (call) => {
    const studentId = call.query.get('studentId');
    const teacherId = call.query.get('teacherId');
    if (studentId) pupilHere(call, studentId);
    const pupils = new Set(pupilsOf(call).map((x) => x.id));
    return {
      items: office(call.world)
        .contracts.filter(
          (x) =>
            (x.student ? pupils.has(x.student.id) : directorHere(call)) &&
            (!studentId || x.student?.id === studentId) &&
            (!teacherId || x.teacher?.id === teacherId),
        )
        .reverse(),
      next: null,
    };
  },
  'POST /contracts': (call) => {
    const { world, body } = call;
    const own = office(world);
    const text = byId(own.revisions, body.revisionId) ?? notFound();
    const pupil = body.studentId ? pupilHere(call, body.studentId) : null;
    const signer = own.representatives.find((x) => x.representativeId === body.representativeId);
    if (pupil && !signer?.canSign) refuse(422, 'REPRESENTATIVE_NOT_VERIFIED');
    const revision = without(text, 'current');
    const teacher = body.teacherId ? teacherOf(world, body.teacherId) : null;
    const x: ContractDto = {
      id: nextId(world),
      kind: body.kind,
      status: Date.parse(body.validFrom) > call.now.getTime() ? 'SCHEDULED' : 'ACTIVE',
      revision,
      operator: null,
      teacher: teacher && { id: teacher.id, fullName: teacher.name },
      student: pupil && { id: pupil.id, fullName: pupil.name },
      representative: signer ? { id: signer.representativeId, fullName: signer.fullName } : null,
      signedOn: body.signedOn,
      validFrom: body.validFrom,
      endedAt: null,
      endReason: null,
      endCheckedAt: null,
      acceptedMarks: body.marks ?? [],
      outdated: false,
    };
    own.contracts.push(x);
    return x;
  },
  'GET /contracts/:id/document': ({ world, params }) =>
    link(byId(office(world).contracts, params.id!)?.kind ?? notFound()),
  'POST /contracts/:id/end': (call) => {
    const x = byId(office(call.world).contracts, call.params.id!) ?? notFound();
    if (x.status === 'ENDED') refuse(409, 'CONTRACT_ALREADY_ENDED');
    return Object.assign(x, {
      status: 'ENDED',
      endedAt: call.now.toISOString(),
      endReason: call.body.reason,
      endCheckedAt: call.now.toISOString(),
    });
  },
  'POST /contract-documents': (call) => {
    const id = nextId(call.world);
    return {
      id,
      uploadUrl: `https://${UPLOAD_HOST}/${id}`,
      expiresAt: new Date(call.now.getTime() + HOUR).toISOString(),
    };
  },
  'POST /contract-documents/:id/confirm': ({ params }) => ({ id: params.id, status: 'VERIFIED' }),

  'GET /documents': (call) => {
    const purchaseId = call.query.get('purchaseId');
    const studentId = call.query.get('studentId');
    const kind = call.query.get('kind');
    const pupils = new Set(pupilsOf(call).map((x) => x.id));
    return pageOf(
      office(call.world)
        .documents.filter(
          (x) =>
            pupils.has(x.studentId) &&
            (!purchaseId || x.purchaseId === purchaseId) &&
            (!studentId || x.studentId === studentId) &&
            (!kind || x.kind === kind),
        )
        .slice()
        .reverse(),
      call.query,
    );
  },
  'POST /documents': (call) => {
    const x = documentView(call);
    office(call.world).documents.push(x);
    return x;
  },
  'GET /documents/:id/files/:locale': ({ world, params }) =>
    link(byId(office(world).documents, params.id!)?.number ?? notFound()),

  'GET /subjects': ({ world }) => ({
    items: world.subjects.map((x) => ({
      id: x.id,
      code: x.code,
      name: x.name,
      ...(office(world).subjectInfo[x.id] ?? {
        category: x.code === 'PYTHON' ? 'FUTURE_SKILLS' : 'SCHOOL_EDUCATION',
        closedAt: null,
      }),
      pupils: new Set(world.enrollments.filter((e) => e.subjectId === x.id).map((e) => e.pupilId))
        .size,
    })),
  }),
  'GET /failed-mail': (call) => ({
    items: office(call.world).mailRepeated
      ? []
      : pupilsOf(call)
          .filter((x) => x.name === 'Артём Сырбу')
          .map((x) => ({
            id: uid(30, 1),
            recipientKind: 'STUDENT',
            recipientName: x.name,
            email: x.email,
            subject: 'Период занятий закончился',
            reason: 'DELIVERY_FAILED',
            createdAt: new Date(Date.parse(call.world.createdAt) - 5 * HOUR).toISOString(),
          })),
  }),
  'POST /failed-mail/:id/repeat': ({ world, params }) => {
    office(world).mailRepeated = true;
    return { id: params.id };
  },
};
