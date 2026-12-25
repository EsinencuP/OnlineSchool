import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';
import type { Readable } from 'node:stream';
import type {
  DocumentData,
  DocumentKind,
  DocumentLocale,
  TemplateContent,
} from '@online-school/api/issued-documents';

export type Paper = {
  kind: DocumentKind;
  number: string;
  issuedAt: Date;
  data: DocumentData;
  template: TemplateContent;
};
const words = {
  ro: {
    titles: {
      PAYMENT_DETAILS: 'Date pentru plată',
      PAYMENT_CONFIRMATION: 'Plată confirmată în baza dovezii bancare',
      LESSON_SUMMARY: 'Situația lecțiilor',
    },
    no: 'Nr.',
    date: 'data',
    operator: 'Operatorul platformei',
    registration: 'IDNO',
    who: 'Cui plătiți',
    paidTo: 'Cine a primit plata',
    executor: 'Profesor, prestatorul lecțiilor',
    beneficiary: 'Beneficiar',
    form: 'Forma de înregistrare',
    bank: 'Banca',
    account: 'Cont (IBAN)',
    purpose: 'Destinația plății',
    whom: 'Pentru cine',
    payer: 'Reprezentantul legal',
    pupil: 'Elevul',
    code: 'cod',
    subject: 'Disciplina sau cursul',
    contract: 'Contractul cu profesorul',
    from: 'din',
    sum: 'Suma',
    lessons: 'Lecții în abonament',
    listPrice: 'Preț întreg al lecției',
    lessonPrice: 'Prețul dvs. al lecției',
    price: 'Prețul abonamentului',
    paid: 'Achitat și verificat',
    due: 'De achitat profesorului',
    rest: 'Rest de achitat',
    valid: 'Datele sunt valabile până la',
    receipt: 'Dovada verificată',
    paidOn: 'Data plății',
    bankRef: 'Numărul operațiunii bancare',
    sender: 'Plătitor',
    amount: 'Suma din dovadă',
    yours: 'Lecțiile dumneavoastră',
    opened: 'Lecții deschise',
    later: 'Se deschid după achitarea restului',
    used: 'Lecții folosite',
    remaining: 'Lecții rămase',
    until: 'Pot fi folosite până la',
    history: 'Lecții folosite',
    empty: 'Nu există încă lecții folosite.',
    results: {
      HELD: 'Lecție desfășurată',
      LATE_CANCELLATION: 'Anulare târzie',
      NO_SHOW: 'Absență',
    },
    prevails: '',
  },
  ru: {
    titles: {
      PAYMENT_DETAILS: 'Реквизиты для оплаты',
      PAYMENT_CONFIRMATION: 'Оплата подтверждена по квитанции',
      LESSON_SUMMARY: 'Сводка занятий',
    },
    no: '№',
    date: 'дата',
    operator: 'Оператор платформы',
    registration: 'IDNO',
    who: 'Кому платить',
    paidTo: 'Кто получил оплату',
    executor: 'Преподаватель, исполнитель занятий',
    beneficiary: 'Получатель',
    form: 'Форма регистрации',
    bank: 'Банк',
    account: 'Счёт (IBAN)',
    purpose: 'Назначение платежа',
    whom: 'За кого',
    payer: 'Законный представитель',
    pupil: 'Ученик',
    code: 'код',
    subject: 'Предмет или курс',
    contract: 'Договор с преподавателем',
    from: 'от',
    sum: 'Сумма',
    lessons: 'Занятий в абонементе',
    listPrice: 'Полная цена занятия',
    lessonPrice: 'Ваша цена занятия',
    price: 'Цена абонемента',
    paid: 'Оплачено и проверено',
    due: 'К оплате преподавателю',
    rest: 'Осталось оплатить',
    valid: 'Реквизиты действуют до',
    receipt: 'Проверенная квитанция',
    paidOn: 'Дата оплаты',
    bankRef: 'Номер банковской операции',
    sender: 'Плательщик',
    amount: 'Сумма по квитанции',
    yours: 'Ваши занятия',
    opened: 'Открыто занятий',
    later: 'Откроются после доплаты',
    used: 'Использовано занятий',
    remaining: 'Осталось занятий',
    until: 'Использовать до',
    history: 'Использованные занятия',
    empty: 'Использованных занятий пока нет.',
    results: {
      HELD: 'Урок проведён',
      LATE_CANCELLATION: 'Поздняя отмена',
      NO_SHOW: 'Неявка',
    },
    prevails: 'Русская версия — для удобства чтения, основная версия — румынская.',
  },
} as const;
const font = (name: string) => fileURLToPath(new URL(`../assets/fonts/${name}`, import.meta.url));

/** The same row always gives the same bytes: no clock, no random numbers, no live data. */
export async function renderIssuedDocument(paper: Paper, locale: DocumentLocale): Promise<Buffer> {
  const t = words[locale];
  const { data, kind } = paper;
  const title = t.titles[kind];
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 54, left: 54, right: 54, bottom: 54 },
    bufferPages: true,
    info: {
      Title: `${title} ${paper.number}`,
      Author: data.operator.name,
      Creator: '2K Academy',
      CreationDate: paper.issuedAt,
      ModDate: paper.issuedAt,
    },
  }) as PDFKit.PDFDocument & Readable;
  const parts: Buffer[] = [];
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (part: Buffer) => parts.push(part));
    doc.once('end', () => resolve(Buffer.concat(parts)));
    doc.once('error', reject);
  });
  doc.registerFont('Body', font('NotoSans-Regular.ttf'));
  doc.registerFont('Heading', font('NotoSans-Bold.ttf'));
  const width = doc.page.width - 108;
  const day = (value: string) => value.slice(0, 10).split('-').reverse().join('.');
  const date = (value: Date, time = false) =>
    new Intl.DateTimeFormat('ro-MD', {
      timeZone: 'Europe/Chisinau',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(value);
  const money = (value: string) => `${value} ${data.currency}`;
  const text = (value: string, size = 10, color = '#172033') => {
    doc.font('Body').fontSize(size).fillColor(color).text(value, 54, doc.y, { width, lineGap: 2 });
  };
  const section = (name: string) => {
    if (doc.y > doc.page.height - 130) doc.addPage();
    doc.moveDown(0.8);
    doc.font('Heading').fontSize(12).fillColor('#172033').text(name, 54, doc.y, { width });
    doc.moveDown(0.3);
  };
  const line = (label: string, value: string | null, strong = false) => {
    if (!value) return;
    const face = strong ? 'Heading' : 'Body';
    const left = width * 0.4;
    const height =
      Math.max(
        doc
          .font('Body')
          .fontSize(9)
          .heightOfString(label, { width: left - 12 }),
        doc
          .font(face)
          .fontSize(10)
          .heightOfString(value, { width: width - left }),
      ) + 8;
    if (doc.y + height > doc.page.height - 60) doc.addPage();
    const y = doc.y;
    doc
      .font('Body')
      .fontSize(9)
      .fillColor('#475569')
      .text(label, 54, y + 4, { width: left - 12 });
    doc
      .font(face)
      .fontSize(10)
      .fillColor('#172033')
      .text(value, 54 + left, y + 3, { width: width - left });
    doc
      .moveTo(54, y + height)
      .lineTo(54 + width, y + height)
      .strokeColor('#e2e8f0')
      .lineWidth(0.5)
      .stroke();
    doc.y = y + height;
  };
  const party = (who: { name: string; form: string; registration: string | null }) =>
    [who.name, who.form, who.registration && `${t.registration} ${who.registration}`]
      .filter(Boolean)
      .join(', ');

  text(`${t.operator}: ${party(data.operator)}`, 8, '#64748b');
  doc.moveDown(0.8);
  doc.font('Heading').fontSize(18).fillColor('#172033').text(title, { width });
  text(`${t.no} ${paper.number}   ${t.date} ${date(paper.issuedAt)}`, 10, '#475569');
  doc.moveDown(0.6);
  text(paper.template[locale].intro);

  section(kind === 'PAYMENT_DETAILS' ? t.who : t.paidTo);
  line(t.executor, party(data.executor), true);
  if (data.details) {
    line(t.beneficiary, data.details.beneficiary);
    line(t.bank, data.details.bank);
    line(t.account, data.details.account, true);
    line(t.purpose, data.details.purpose, true);
    line(t.valid, day(data.details.validUntil));
  }
  section(t.whom);
  line(t.payer, data.payer);
  line(t.pupil, `${data.pupil.name}, ${t.code} ${data.pupil.code}`);
  line(t.subject, data.subject);
  line(t.contract, `${t.no} ${data.contract.ref} ${t.from} ${day(data.contract.signedOn)}`);
  if (data.receipt) {
    section(t.receipt);
    line(t.paidOn, day(data.receipt.paidOn));
    line(t.bankRef, data.receipt.bankRef);
    line(t.sender, data.receipt.payer);
    line(t.amount, money(data.receipt.amount), true);
  }
  section(t.sum);
  line(t.lessons, String(data.lessons));
  if (data.listPrice !== data.lessonPrice) line(t.listPrice, money(data.listPrice));
  line(t.lessonPrice, money(data.lessonPrice));
  line(t.price, money(data.price));
  line(t.paid, money(data.paid));
  if (kind === 'PAYMENT_DETAILS') line(t.due, money(data.due), true);
  else if (Number(data.due)) line(t.rest, money(data.due));
  if (data.rights) {
    section(t.yours);
    line(t.opened, String(data.rights.opened), true);
    if (data.rights.later) line(t.later, String(data.rights.later));
    line(t.used, String(data.rights.used));
    line(t.remaining, String(data.rights.remaining), true);
    line(t.until, data.rights.useUntil && day(data.rights.useUntil));
  }
  if (data.history) {
    section(t.history);
    if (!data.history.length) text(t.empty);
    for (const lesson of data.history)
      line(date(new Date(lesson.at), true), t.results[lesson.result]);
  }
  doc.moveDown(1);
  doc.font('Body').fontSize(10);
  const closing = doc.heightOfString(paper.template[locale].note, { width, lineGap: 2 }) + 24;
  if (doc.y + closing > doc.page.height - 56) doc.addPage();
  text(paper.template[locale].note);
  if (t.prevails) {
    doc.moveDown(0.5);
    text(t.prevails, 8, '#64748b');
  }
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(pages.start + i);
    doc.page.margins.bottom = 0;
    doc
      .font('Body')
      .fontSize(8)
      .fillColor('#64748b')
      .text(`${paper.number}  |  ${i + 1} / ${pages.count}`, 54, doc.page.height - 34, {
        width,
        align: 'right',
        lineBreak: false,
      });
  }
  doc.end();
  return finished;
}
