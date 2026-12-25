import type { SkillDto } from '@online-school/api-contracts';
import { Check } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { alongPath, currentSkill, LEVELS } from './data';
import { LevelSteps } from './parts';

/** Stations stand a little off the line, so the path reads as a path and not as a table. */
const WAVE = [0, 16, -4, 12, -8];
const WIDE = { row: 168, top: 54, side: 14 };
/** On a phone the path goes down along the left side and the names stand to the right of it. */
const TALL = { row: 104, top: 50, left: 48 };

/** Where each station stands: rows go right, then left, like a path on a map. */
export function layout(count: number, width: number) {
  if (width < 520) {
    const points = Array.from({ length: count }, (_, i) => ({
      x: TALL.left + WAVE[i % 5]!,
      y: i * TALL.row + TALL.top,
      row: 0,
    }));
    return { tall: true, cell: width, points, height: count * TALL.row };
  }
  const columns = Math.max(3, Math.min(5, Math.floor(width / 180)));
  const cell = (width - 2 * WIDE.side) / columns;
  const points = Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / columns);
    const place = i % columns;
    const column = row % 2 ? columns - 1 - place : place;
    return {
      x: WIDE.side + cell * (column + 0.5),
      y: row * WIDE.row + WIDE.top + WAVE[(column + row) % 5]!,
      row,
    };
  });
  return { tall: false, cell, points, height: Math.ceil(count / columns) * WIDE.row + 8 };
}

type Place = ReturnType<typeof layout>;
export function line({ points, cell, tall }: Place, count = points.length) {
  const own = points.slice(0, count);
  let d = own[0] ? `M${own[0].x},${own[0].y}` : '';
  own.slice(1).forEach((p, i) => {
    const from = own[i]!;
    if (tall) {
      const half = (from.y + p.y) / 2;
      d += `C${from.x},${half} ${p.x},${half} ${p.x},${p.y}`;
    } else if (from.row === p.row) {
      const half = (from.x + p.x) / 2;
      d += `C${half},${from.y} ${half},${p.y} ${p.x},${p.y}`;
    } else {
      // The turn at the end of a row goes round the name under the station.
      const out = (from.row % 2 ? -1 : 1) * cell * 0.62;
      d += `C${from.x + out},${from.y} ${p.x + out},${p.y} ${p.x},${p.y}`;
    }
  });
  return d;
}

/**
 * The path of knowledge: every station is a skill, its three steps are the level given by the
 * teacher. The solid line ends where the pupil is now; nothing is awarded for time or clicks.
 */
export function Trail({ skills, onOpen }: { skills: SkillDto[]; onOpen: (x: SkillDto) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(760);
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setWidth(el.clientWidth || 760);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const path = alongPath(skills);
  const now = currentSkill(skills);
  const place = layout(path.length, width);
  const { tall, cell, points, height } = place;
  const reached = path.findIndex((x) => x.skillId === now?.skillId);
  const passed = reached < 0 ? path.length : reached + 1;
  return (
    <div ref={box} className={`trail squared${tall ? ' tall' : ''}`} style={{ height }}>
      <svg width={width} height={height} aria-hidden="true">
        <path d={line(place)} className="trail-ahead" />
        <path d={line(place, passed)} className="trail-done" />
      </svg>
      <ol className="trail-stops">
        {path.map((x, i) => {
          const { step, name, tone } = LEVELS[x.status];
          const here = x.skillId === now?.skillId;
          return (
            <li
              key={x.skillId}
              style={
                tall
                  ? { left: points[i]!.x - 34, top: points[i]!.y - 34, right: 8 }
                  : { left: points[i]!.x - cell / 2, top: points[i]!.y - 34, width: cell }
              }
            >
              <button
                type="button"
                className={`station tone-${tone}${here ? ' here' : ''}${step ? '' : ' ahead'}`}
                onClick={() => onOpen(x)}
              >
                {here && <img src="/mascot.svg" alt="" className="station-me" />}
                <span className="station-dot">
                  {step === 3 ? <Check size={28} strokeWidth={3} /> : <b>{i + 1}</b>}
                </span>
                <span className="station-text">
                  <span className="station-name">{x.name}</span>
                  <span className="station-level">
                    <LevelSteps level={x.status} />
                    {here ? `${name}, ты здесь` : name}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
