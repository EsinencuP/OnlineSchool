import {
  createSubject,
  listAcademyHours,
  listContractRevisions,
  listDirectorSaleConditions,
  listDocumentTemplates,
  listOperatorVersions,
  listSubjects,
  publishAcademyHours,
  publishContractRevision,
  publishDirectorSaleCondition,
  publishDocumentTemplate,
  publishOperatorVersion,
  retireDirectorSaleCondition,
  setSubjectState,
  type DocumentTemplateDto,
  type PublishContractRevisionDto,
  type PublishTemplateDto,
  type SaleConditionVersionDto,
  type SubjectCreateRequest,
} from '@online-school/api-contracts';
import { useData } from '../../api/data';
import { Segmented } from '../../shared/analytics';
import { dayKey, fmtDay, fmtMoney, plural, schoolIso } from '../../shared/format';
import { Badge, Bar, Empty, Notice, Panel, SubjectSign } from '../../shared/ui';
import { Act, Area, Input, Select } from '../form';
import {
  CATEGORY,
  CONTRACT_KIND,
  DOCUMENT_KIND,
  hoursText,
  label,
  LOCALE,
  VERSION,
} from '../labels';
import { Facts, Mark, openable, PageHead, Section } from '../parts';
import { Ready } from '../state';
import { FileInput } from '../upload';
import { useUrl } from '../url';

type Tab = 'prices' | 'subjects' | 'hours' | 'operator' | 'texts' | 'papers';
const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const categories = Object.entries(CATEGORY);
/** A chosen day starts at the school midnight, today means right now. */
const from = (day: string | undefined) =>
  day && day > dayKey(new Date().toISOString()) ? { validFrom: schoolIso(day, '00:00') } : {};

/** Question of the screen: by which rules the academy works now and from which date they change. */
export function Settings() {
  const url = useUrl();
  const tab = (url.get('tab') || 'prices') as Tab;
  return (
    <>
      <PageHead
        title="Настройки"
        text="Каждое изменение действует со своей даты. Проданное раньше остаётся на прежних условиях."
      />
      <div className="toolbar">
        <Segmented<Tab>
          label="Раздел"
          value={tab}
          onChange={(v) => url.set({ tab: v === 'prices' ? null : v })}
          options={[
            ['prices', 'Цены'],
            ['subjects', 'Предметы'],
            ['hours', 'Часы работы'],
            ['operator', 'Реквизиты'],
            ['texts', 'Тексты договоров'],
            ['papers', 'Документы об оплате'],
          ]}
        />
      </div>
      {tab === 'prices' && <Prices />}
      {tab === 'subjects' && <Subjects />}
      {tab === 'hours' && <Hours />}
      {tab === 'operator' && <Operator />}
      {tab === 'texts' && <Texts />}
      {tab === 'papers' && <Papers />}
    </>
  );
}

const many = (n: number) => `${n} ${plural(n, 'занятие', 'занятия', 'занятий')}`;
const days = (n: number | null) => (n === null ? '—' : `${n} ${plural(n, 'день', 'дня', 'дней')}`);
/** The price in force, the one announced after it and the former ones. */
const priceOf = (versions: SaleConditionVersionDto[]) => {
  const now = versions.find((x) => x.status === 'ACTIVE') ?? versions[0]!;
  const next = versions.find((x) => x.status === 'SCHEDULED' && !x.validTo);
  return { now, next, past: versions.filter((x) => x !== now && x !== next) };
};

function Prices() {
  const url = useUrl();
  const list = useData('director/sale-conditions', (o) => listDirectorSaleConditions(undefined, o));
  return (
    <section className="card section">
      <PriceForm />
      <Ready of={list}>
        {({ items }) => {
          const codes = [...new Set(items.map((x) => x.code))];
          const versionsOf = (code: string) =>
            items.filter((x) => x.code === code).sort((a, b) => b.version - a.version);
          const opened = codes.find((x) => x === url.get('price'));
          if (!codes.length)
            return <Empty title="Цен пока нет" text="Добавьте первый пакет занятий." />;
          return (
            <>
              <div className="table-wrap">
                <table className="data cards">
                  <thead>
                    <tr>
                      <th scope="col">Пакет</th>
                      <th scope="col">Цена пакета</th>
                      <th scope="col">За занятие</th>
                      <th scope="col">Срок</th>
                      <th scope="col">Действует</th>
                      <th scope="col">Состояние</th>
                    </tr>
                  </thead>
                  <tbody>
                    {codes.map((code) => {
                      const { now, next } = priceOf(versionsOf(code));
                      return (
                        <tr key={code} {...openable(() => url.set({ price: code }))}>
                          <td className="cell-main">
                            <b>{many(now.lessonCount)}</b>
                            <span className="row-sub">{CATEGORY[now.category ?? '']}</span>
                          </td>
                          <td data-label="Цена пакета">
                            <b className="price-sum num">{fmtMoney(now.price, now.currency)}</b>
                          </td>
                          <td data-label="За занятие" className="num">
                            {fmtMoney(now.unitPrice, now.currency)}
                          </td>
                          <td data-label="Срок">{days(now.durationDays)}</td>
                          <td data-label="Действует" className="num">
                            {term(now)}
                            {next && (
                              <span className="row-sub">
                                с {fmtDay(next.validFrom)} будет{' '}
                                {fmtMoney(next.price, next.currency)}
                              </span>
                            )}
                          </td>
                          <td className="cell-act">
                            <Mark map={VERSION} code={now.status} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {opened && (
                <Price versions={versionsOf(opened)} onClose={() => url.set({ price: null })} />
              )}
            </>
          );
        }}
      </Ready>
    </section>
  );
}

function PriceForm({ last }: { last?: SaleConditionVersionDto }) {
  return (
    <Act
      label={last ? 'Изменить цену' : 'Новый пакет'}
      button="Назначить цену"
      look={last ? 'btn-ghost btn-sm' : 'btn-dark'}
      version={last?.version ?? 0}
      run={(command, input, _, version) => {
        const body = {
          code: last?.code ?? (input.code ?? '').toUpperCase(),
          expectedVersion: version,
          category: (last?.category ?? input.category) as 'SCHOOL_EDUCATION',
          lessonCount: Number(input.lessonCount),
          durationDays: Number(input.durationDays),
          priceBeforeDiscount: (input.price ?? '').replace(',', '.'),
          discount: '0',
          basis: input.basis ?? '',
          ...from(input.validFrom),
        };
        return command.run(body, (o) => publishDirectorSaleCondition(body, o), 'Цена назначена');
      }}
    >
      {!last && (
        <div className="form-row">
          <Input
            name="code"
            label="Код пакета"
            required
            pattern="[A-Za-z][A-Za-z0-9_\-]{0,39}"
            hint="Латинские буквы и цифры"
          />
          <Select name="category" label="Направление" options={categories} />
        </div>
      )}
      <div className="form-row">
        <Input
          name="lessonCount"
          label="Занятий в пакете"
          type="number"
          min={8}
          defaultValue={last?.lessonCount ?? 8}
          required
        />
        <Input
          name="durationDays"
          label="Срок, дней"
          type="number"
          min={1}
          defaultValue={last?.durationDays ?? 30}
          required
        />
      </div>
      <div className="form-row">
        <Input
          name="price"
          label="Цена пакета, лей"
          inputMode="decimal"
          pattern="\d+([.,]\d{1,2})?"
          defaultValue={last ? String(Number(last.price)) : ''}
          required
        />
        <Input
          name="validFrom"
          label="Действует с"
          type="date"
          min={dayKey(new Date().toISOString())}
          hint="Не заполнено: с этой минуты"
        />
      </div>
      <Input name="basis" label="Основание" required minLength={5} maxLength={500} />
    </Act>
  );
}

const term = (x: { validFrom: string; validTo?: string | null }) =>
  `с ${fmtDay(x.validFrom)}${x.validTo ? ` по ${fmtDay(x.validTo)}` : ''}`;

/** One package: what a family pays now, what comes next and how the price changed before. */
function Price({
  versions,
  onClose,
}: {
  versions: SaleConditionVersionDto[];
  onClose: () => void;
}) {
  const last = versions[0]!;
  const { now, next, past } = priceOf(versions);
  const retire = (x: SaleConditionVersionDto, text: string) => (
    <Act
      label={text}
      tone="btn-danger"
      run={(command, input) => {
        const body = { basis: input.basis ?? '' };
        return command.run(body, (o) => retireDirectorSaleCondition(x.id, body, o), 'Готово');
      }}
    >
      <Input name="basis" label="Причина" required minLength={5} maxLength={500} />
    </Act>
  );
  return (
    <Panel title={many(now.lessonCount)} variant="modal" onClose={onClose}>
      <Section title="Цена для семьи">
        <p>
          <b className="big num">{fmtMoney(now.price, now.currency)}</b>
          <span className="row-sub">
            {fmtMoney(now.unitPrice, now.currency)} за занятие, срок {days(now.durationDays)}
          </span>
        </p>
        <Facts
          of={[
            ['Состояние', <Mark key="state" map={VERSION} code={now.status} />],
            ['Направление', CATEGORY[now.category ?? '']],
            ['Код пакета', now.code],
            ['Действует', term(now)],
            ['Основание', now.publicationBasis],
          ]}
        />
        {next && (
          <Notice tone="blue">
            С {fmtDay(next.validFrom)} цена {fmtMoney(next.price, next.currency)} за{' '}
            {many(next.lessonCount)}. Чтобы задать другую, сначала отмените эту.
          </Notice>
        )}
        <div className="steps">
          {next ? retire(next, 'Отменить новую цену') : <PriceForm last={last} />}
          {!now.validTo && now !== next && retire(now, 'Снять с продажи')}
        </div>
      </Section>
      {past.length > 0 && (
        <Section title="Прежние цены">
          <ol className="history">
            {past.map((x) => (
              <li key={x.id} className="history-item">
                <b>
                  {fmtMoney(x.price, x.currency)} за {many(x.lessonCount)}
                </b>
                <span className="muted">{term(x)}</span>
                {x.publicationBasis && <p>{x.publicationBasis}</p>}
              </li>
            ))}
          </ol>
        </Section>
      )}
    </Panel>
  );
}

function Subjects() {
  const list = useData('subjects', (o) => listSubjects(o));
  return (
    <>
      <Act
        label="Новый предмет"
        button="Добавить"
        look="btn-dark"
        run={(command, input) => {
          const body = {
            code: input.code ?? '',
            name: input.name ?? '',
            category: input.category as SubjectCreateRequest['category'],
          };
          return command.run(body, (o) => createSubject(body, o), 'Предмет добавлен');
        }}
      >
        <div className="form-row">
          <Input name="name" label="Название" required maxLength={200} />
          <Input name="code" label="Код" required maxLength={80} hint="Латинские буквы" />
        </div>
        <Select
          name="category"
          label="Направление"
          options={categories}
          hint="От него зависят цена и длина занятия. Потом не меняется."
        />
      </Act>
      <Ready of={list}>
        {({ items }) => (
          <section className="card section">
            <div className="table-wrap">
              <table className="data cards">
                <thead>
                  <tr>
                    <th scope="col">Предмет</th>
                    <th scope="col">Направление</th>
                    <th scope="col">Учатся сейчас</th>
                    <th scope="col">Набор</th>
                    <th scope="col">
                      <span className="sr-only">Действие</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((x) => (
                    <tr key={x.id}>
                      <td className="cell-main">
                        <span className="cell-person">
                          <SubjectSign name={x.name} size={36} />
                          <b>{x.name}</b>
                        </span>
                      </td>
                      <td data-label="Направление">{CATEGORY[x.category ?? ''] ?? 'Не указано'}</td>
                      <td data-label="Учатся сейчас">
                        <span className="load">
                          <b className="num">{x.pupils}</b>
                          <Bar
                            value={x.pupils}
                            max={Math.max(1, ...items.map((i) => i.pupils))}
                            color="var(--blue)"
                          />
                        </span>
                      </td>
                      <td data-label="Набор">
                        <Badge tone={x.closedAt ? 'neutral' : 'teal'}>
                          {x.closedAt ? `Закрыт с ${fmtDay(x.closedAt)}` : 'Открыт'}
                        </Badge>
                      </td>
                      <td className="cell-wide r">
                        <Act
                          label={x.closedAt ? 'Открыть набор' : 'Закрыть набор'}
                          run={(command) => {
                            const body = { open: Boolean(x.closedAt) };
                            return command.run(
                              body,
                              (o) => setSubjectState(x.id, body, o),
                              x.closedAt ? 'Набор открыт' : 'Набор закрыт',
                            );
                          }}
                        >
                          <p>
                            {x.closedAt
                              ? 'Предмет снова можно выбрать в новых заявках.'
                              : 'Новых учеников не будет, нынешние продолжат заниматься.'}
                          </p>
                        </Act>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </Ready>
    </>
  );
}

function Hours() {
  const list = useData('director/academy-hours', (o) => listAcademyHours(o));
  return (
    <Ready of={list}>
      {({ items }) => {
        const current = items.find((x) => x.status === 'ACTIVE') ?? items[0];
        return (
          <>
            <Act
              label="Изменить часы работы"
              button="Назначить"
              look="btn-dark"
              run={(command, input) => {
                const body = {
                  days: DAYS.flatMap((_, i) => {
                    const [opens, closes] = [input[`opens${i}`], input[`closes${i}`]];
                    return opens && closes ? [{ day: i + 1, opens, closes }] : [];
                  }),
                  basis: input.basis ?? '',
                  ...from(input.validFrom),
                };
                return command.run(body, (o) => publishAcademyHours(body, o), 'Часы назначены');
              }}
            >
              <p className="muted">Время Кишинёва. Пустые поля означают выходной.</p>
              {DAYS.map((name, i) => {
                const day = current?.days.find((x) => x.day === i + 1);
                return (
                  <div className="form-row" key={name}>
                    <Input
                      name={`opens${i}`}
                      label={`${name}, с`}
                      type="time"
                      defaultValue={day?.opens}
                    />
                    <Input name={`closes${i}`} label="до" type="time" defaultValue={day?.closes} />
                  </div>
                );
              })}
              <Input name="validFrom" label="Действует с" type="date" hint="Не заполнено: сразу" />
              <Input name="basis" label="Основание" required minLength={5} maxLength={500} />
            </Act>
            {current && (
              <section className="card section">
                <div className="card-head">
                  <h2>Часы работы академии</h2>
                  <Badge tone={label(VERSION, current.status).tone}>
                    {label(VERSION, current.status).text}
                  </Badge>
                </div>
                <Week days={current.days} />
                <Facts
                  of={[
                    ['Действует', term(current)],
                    ['Основание', current.basis],
                  ]}
                />
              </section>
            )}
            {items.length > 1 && (
              <section className="card section">
                <h2>Другие версии</h2>
                <ul className="rows">
                  {items
                    .filter((x) => x !== current)
                    .map((x) => (
                      <li key={x.id} className="row">
                        <span className="grow">
                          <b>{term(x)}</b>
                          <span className="row-sub">
                            {hoursText(x.days)}. {x.basis}
                          </span>
                        </span>
                        <Badge tone={label(VERSION, x.status).tone}>
                          {label(VERSION, x.status).text}
                        </Badge>
                      </li>
                    ))}
                </ul>
              </section>
            )}
            {!items.length && (
              <section className="card">
                <Empty
                  title="Часы работы не указаны"
                  text="Их увидят ученики и преподаватели рядом с контактом менеджера."
                />
              </section>
            )}
          </>
        );
      }}
    </Ready>
  );
}

const DAY_START = 6;
const part = (time: string) => {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return ((h + m / 60 - DAY_START) / (24 - DAY_START)) * 100;
};

/** The same week as the contact card shows it, drawn on one scale from six in the morning. */
function Week({ days }: { days: { day: number; opens: string; closes: string }[] }) {
  return (
    <ul className="hours-week">
      {DAYS.map((name, i) => {
        const day = days.find((x) => x.day === i + 1);
        return (
          <li key={name}>
            <b>{name}</b>
            <span className="hours-bar" aria-hidden="true">
              {day && (
                <i
                  style={{
                    left: `${Math.max(0, part(day.opens))}%`,
                    right: `${100 - part(day.closes === '00:00' ? '24:00' : day.closes)}%`,
                  }}
                />
              )}
            </span>
            <span className={day ? 'num' : 'muted'}>
              {day ? `${day.opens}–${day.closes}` : 'выходной'}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Operator() {
  const list = useData('director/operator-versions', (o) => listOperatorVersions(o));
  return (
    <Ready of={list}>
      {({ items }) => {
        const [last] = [...items].sort((a, b) => b.validFrom.localeCompare(a.validFrom));
        return (
          <>
            <Act
              label={last ? 'Новые реквизиты' : 'Указать реквизиты'}
              button="Сохранить"
              look="btn-dark"
              version={last?.id}
              run={(command, input, _, previousId) => {
                const body = {
                  legalName: input.legalName ?? '',
                  legalForm: input.legalForm ?? '',
                  ...(input.number ? { registrationNumber: input.number } : {}),
                  validFrom: from(input.validFrom).validFrom ?? new Date().toISOString(),
                  ...(previousId ? { previousId } : {}),
                };
                // The time of the click must not change the key of a repeated attempt.
                return command.run({ ...body, validFrom: input.validFrom }, (o) =>
                  publishOperatorVersion(body, o),
                );
              }}
            >
              <p className="muted">
                Новые договоры возьмут эти данные. В подписанных останутся прежние.
              </p>
              <Input
                name="legalName"
                label="Полное наименование"
                required
                defaultValue={last?.legalName}
              />
              <div className="form-row">
                <Input name="legalForm" label="Форма" required defaultValue={last?.legalForm} />
                <Input name="number" label="IDNO" defaultValue={last?.registrationNumber ?? ''} />
              </div>
              <Input name="validFrom" label="Действует с" type="date" hint="Не заполнено: сразу" />
            </Act>
            {items.map((x) => (
              <section className="card section" key={x.id}>
                <div className="card-head">
                  <h2>{x.legalName}</h2>
                  <Badge tone={label(VERSION, x.status).tone}>
                    {label(VERSION, x.status).text}
                  </Badge>
                </div>
                <Facts
                  of={[
                    ['Форма', x.legalForm],
                    ['IDNO', x.registrationNumber],
                    ['Действует', term(x)],
                  ]}
                />
              </section>
            ))}
            {!items.length && (
              <section className="card">
                <Empty title="Реквизиты не указаны" text="Без них нельзя занести договор." />
              </section>
            )}
          </>
        );
      }}
    </Ready>
  );
}

function Texts() {
  const list = useData('contract-revisions', (o) => listContractRevisions(o));
  return (
    <>
      <Act
        label="Новая редакция"
        button="Опубликовать"
        look="btn-dark"
        run={(command, input) => {
          const marks = (input.marks ?? '')
            .split('\n')
            .map((x) => x.trim())
            .filter(Boolean);
          const body: PublishContractRevisionDto = {
            kind: input.kind as PublishContractRevisionDto['kind'],
            revision: input.revision ?? '',
            locale: input.locale as 'ru',
            publishedAt: schoolIso(input.publishedOn ?? '', '00:00'),
            ...(input.documentId ? { documentId: input.documentId } : {}),
            ...(marks.length ? { marks, requiredMarks: marks } : {}),
          };
          return command.run(
            body,
            (o) => publishContractRevision(body, o),
            'Редакция опубликована',
          );
        }}
      >
        <Select name="kind" label="Документ" options={Object.entries(CONTRACT_KIND)} />
        <div className="form-row">
          <Input name="revision" label="Редакция" required placeholder="1.0" maxLength={40} />
          <Select name="locale" label="Язык" options={Object.entries(LOCALE)} />
        </div>
        <Input
          name="publishedOn"
          label="Дата публикации"
          type="date"
          required
          max={dayKey(new Date().toISOString())}
        />
        <FileInput label="Текст" kind="CONTRACT" />
        <Area
          name="marks"
          label="Обязательные отметки"
          hint="Каждая с новой строки. Их ставит тот, кто принимает документ."
        />
      </Act>
      <Ready of={list}>
        {({ items }) =>
          items.length ? (
            <section className="card section">
              <div className="table-wrap">
                <table className="data cards">
                  <thead>
                    <tr>
                      <th scope="col">Документ</th>
                      <th scope="col">Редакция</th>
                      <th scope="col">Опубликована</th>
                      <th scope="col" className="r">
                        Отметок
                      </th>
                      <th scope="col">Состояние</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((x) => (
                      <tr key={x.id}>
                        <td className="cell-main">
                          <b>{CONTRACT_KIND[x.kind]}</b>
                        </td>
                        <td data-label="Редакция">
                          {x.revision}, {LOCALE[x.locale]}
                        </td>
                        <td data-label="Опубликована" className="num">
                          {fmtDay(x.publishedAt)}
                        </td>
                        <td data-label="Отметок" className="r num">
                          {x.marks.length}
                        </td>
                        <td className="cell-act">
                          <Badge tone={x.current ? 'teal' : 'neutral'}>
                            {x.current ? 'Последняя' : 'Прежняя'}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <section className="card">
              <Empty title="Текстов пока нет" text="Опубликуйте редакцию, чтобы занести договор." />
            </section>
          )
        }
      </Ready>
    </>
  );
}

function Papers() {
  const list = useData('director/document-templates', (o) => listDocumentTemplates(o));
  return (
    <Ready of={list}>
      {({ items }) => (
        <>
          <p className="muted">
            Имена, суммы и даты подставит система. Уже выданные документы сохраняют прежний текст.
          </p>
          <div className="cols-half">
            {items.map((x) => (
              <Paper key={x.kind} of={x} />
            ))}
          </div>
        </>
      )}
    </Ready>
  );
}

function Paper({ of }: { of: DocumentTemplateDto }) {
  const text = (locale: 'ro' | 'ru') => (
    <>
      <Area
        name={`${locale}Intro`}
        label={`Перед данными, ${LOCALE[locale]}`}
        required
        minLength={5}
        maxLength={1500}
        defaultValue={of[locale].intro}
      />
      <Area
        name={`${locale}Note`}
        label={`После данных, ${LOCALE[locale]}`}
        required
        minLength={5}
        maxLength={3000}
        defaultValue={of[locale].note}
      />
    </>
  );
  return (
    <section className="card section">
      <div className="card-head">
        <h2>{DOCUMENT_KIND[of.kind]}</h2>
        <Badge tone={of.version ? 'teal' : 'yellow'}>
          {of.version ? 'Действует' : 'Ждёт вашего утверждения'}
        </Badge>
      </div>
      <p className="muted">
        {of.publishedAt
          ? `Редакция ${of.version}, ${of.publishedBy}, ${fmtDay(of.publishedAt)}`
          : 'Менеджер не может выдать документ, пока текст не утверждён.'}
      </p>
      <blockquote className="paper-text">
        <p>{of.ru.intro}</p>
        <p>{of.ru.note}</p>
      </blockquote>
      <Facts
        of={[
          ...(of.kind === 'PAYMENT_DETAILS'
            ? ([['Действует рабочих дней', of.validDays]] as [string, number | null][])
            : []),
          ['Хранить лет', of.retentionYears ?? 'не указано'],
        ]}
      />
      <Act
        label={of.version ? 'Изменить текст' : 'Проверить и утвердить'}
        button="Утвердить"
        look={of.version ? 'btn-ghost btn-sm' : 'btn-dark btn-sm'}
        version={of.version}
        run={(command, input, _, version) => {
          const body: PublishTemplateDto = {
            kind: of.kind,
            expectedVersion: version,
            ro: { intro: input.roIntro ?? '', note: input.roNote ?? '' },
            ru: { intro: input.ruIntro ?? '', note: input.ruNote ?? '' },
            ...(input.validDays ? { validDays: Number(input.validDays) } : {}),
            ...(input.retentionYears ? { retentionYears: Number(input.retentionYears) } : {}),
          };
          return command.run(body, (o) => publishDocumentTemplate(body, o), 'Текст утверждён');
        }}
      >
        {text('ro')}
        {text('ru')}
        <div className="form-row">
          {of.kind === 'PAYMENT_DETAILS' && (
            <Input
              name="validDays"
              label="Действует рабочих дней"
              type="number"
              required
              min={1}
              max={30}
              defaultValue={of.validDays ?? ''}
            />
          )}
          <Input
            name="retentionYears"
            label="Хранить лет"
            type="number"
            min={1}
            defaultValue={of.retentionYears ?? ''}
            hint="Срок назовёт бухгалтер. Не заполнено: без срока"
          />
        </div>
      </Act>
    </section>
  );
}
