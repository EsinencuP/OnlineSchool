import { NavLink } from 'react-router-dom';
import { usePeriods } from './data';

/** Three questions about money: what is owed to the academy, what families paid, what is closed. */
export function FinanceTabs() {
  const ready = usePeriods().data?.items.filter((x) => x.finished && !x.closedAt).length;
  return (
    <nav className="tabs" aria-label="Финансы">
      <NavLink to="/director/finance" end>
        Комиссия
      </NavLink>
      <NavLink to="/director/finance/payments">Оплаты семей</NavLink>
      <NavLink to="/director/finance/periods">
        Периоды {Boolean(ready) && <span className="n">{ready}</span>}
      </NavLink>
    </nav>
  );
}
