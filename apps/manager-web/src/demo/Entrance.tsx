import { ArrowRight, RotateCcw } from 'lucide-react';
import type { Role } from '../shared/Shell';
import type { Tone } from '../shared/ui';
import { demoRole, enterAs, resetDemo } from './server';

const ROLES: { role: Role; name: string; text: string; tone: Tone; mood: string }[] = [
  {
    role: 'student',
    name: 'Ученик',
    text: 'Ближайший урок, задания, путь знаний',
    tone: 'blue',
    mood: 'win',
  },
  {
    role: 'teacher',
    name: 'Преподаватель',
    text: 'Уроки дня, журнал, проверка работ',
    tone: 'teal',
    mood: 'write',
  },
  {
    role: 'manager',
    name: 'Менеджер',
    text: 'Заявки, ученики, расписание, оплаты',
    tone: 'yellow',
    mood: 'search',
  },
  {
    role: 'director',
    name: 'Руководитель',
    text: 'Решения, команда, комиссия, настройки',
    tone: 'violet',
    mood: 'idea',
  },
];

/** The first page of the demo instead of the sign-in: a cabinet is chosen, not entered. */
export function DemoEntrance() {
  return (
    <main className="demo-entrance">
      <header>
        <img src="/logo.svg" alt="2K Academy" />
        <h1>Чей кабинет открыть?</h1>
        <p>
          Все люди, уроки и суммы здесь придуманы. Изменения видны во всех четырёх кабинетах и живут
          до закрытия вкладки.
        </p>
      </header>
      <div className="demo-roles">
        {ROLES.map((x) => (
          <button
            key={x.role}
            type="button"
            className={`tile tone-${x.tone}`}
            onClick={() => enterAs(x.role)}
          >
            <img src={`/mascot-${x.mood}.svg`} alt="" />
            <b>{x.name}</b>
            <span>{x.text}</span>
            <ArrowRight size={22} aria-hidden="true" />
          </button>
        ))}
      </div>
    </main>
  );
}

/** Always visible, so invented data is never taken for real. */
export function DemoBar() {
  const current = demoRole();
  if (!current) return null;
  return (
    <div className="demo-bar" role="region" aria-label="Демонстрация">
      <b>Демо, данные придуманы</b>
      <div className="demo-switch" role="group" aria-label="Кабинет">
        {ROLES.map((x) => (
          <button
            key={x.role}
            type="button"
            aria-pressed={x.role === current}
            onClick={() => enterAs(x.role)}
          >
            {x.name}
          </button>
        ))}
      </div>
      <select
        className="demo-select"
        aria-label="Кабинет"
        value={current}
        onChange={(e) => enterAs(e.target.value as Role)}
      >
        {ROLES.map((x) => (
          <option key={x.role} value={x.role}>
            {x.name}
          </option>
        ))}
      </select>
      <button type="button" className="demo-reset" onClick={resetDemo}>
        <RotateCcw size={14} /> <span>Сбросить</span>
      </button>
    </div>
  );
}
