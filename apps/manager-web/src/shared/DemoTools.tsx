import { RotateCcw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ROLE_LABEL, type Role } from './Shell';

/** Only the demo build imports this file: the working cabinets have no role switch and no reset. */
export function DemoSwitch({ role }: { role: Role }) {
  const navigate = useNavigate();
  return (
    <div className="role-switch" role="group" aria-label="Демо: переключить кабинет">
      {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
        <button key={r} type="button" aria-pressed={r === role} onClick={() => navigate(`/${r}`)}>
          {ROLE_LABEL[r]}
        </button>
      ))}
    </div>
  );
}

export function DemoReset({ onReset }: { onReset: () => void }) {
  return (
    <button
      type="button"
      className="nav-link"
      style={{ background: 'none', border: 0 }}
      onClick={onReset}
    >
      <RotateCcw size={18} /> Сбросить демо-данные
    </button>
  );
}
