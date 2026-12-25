import { Activity, Gavel, House, Settings2, UsersRound, Wallet } from 'lucide-react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Cabinet } from '../Cabinet';
import { useFailedMail } from '../FailedMail';
import { Payments } from '../Payments';
import { Commission } from './Commission';
import { findPeople, useDirector } from './data';
import { Decisions } from './Decisions';
import { FinanceTabs } from './FinanceTabs';
import { DirectorHome } from './Home';
import { Periods } from './Periods';
import { useWaiting } from './queue';
import { Settings } from './Settings';
import { System, useQueues } from './System';
import { Team } from './Team';
import './director.css';

const SEARCH = { placeholder: 'Сотрудник или кандидат', find: findPeople };

/** Old addresses live in letters and bookmarks: they open the same thing at its new place. */
function Moved({ to }: { to: string }) {
  return <Navigate to={to + useLocation().search} replace />;
}

export default function DirectorCabinet() {
  const me = useDirector();
  const { jobs } = useWaiting();
  const mail = useFailedMail().data?.items.length ?? 0;
  const dead = useQueues().data?.outbox.dead ?? 0;
  return (
    <Cabinet
      role="director"
      person={{ name: me.data?.displayName ?? '', caption: 'Руководитель' }}
      search={SEARCH}
      nav={[
        { to: '/director', label: 'Обзор', icon: <House size={20} />, tab: true },
        {
          to: '/director/decisions',
          label: 'Решения',
          icon: <Gavel size={20} />,
          count: jobs.length,
          urgent: jobs.some((x) => x.tone === 'problem'),
          tab: true,
        },
        { to: '/director/team', label: 'Команда', icon: <UsersRound size={20} />, tab: true },
        { to: '/director/finance', label: 'Финансы', icon: <Wallet size={20} />, tab: true },
        { to: '/director/settings', label: 'Настройки', icon: <Settings2 size={20} /> },
        {
          to: '/director/system',
          label: 'Система',
          icon: <Activity size={20} />,
          count: dead + mail,
        },
      ]}
    >
      <Routes>
        <Route index element={<DirectorHome />} />
        <Route path="decisions" element={<Decisions />} />
        <Route path="team" element={<Team />} />
        <Route path="finance" element={<Commission />} />
        <Route
          path="finance/payments"
          element={<Payments role="director" tabs={<FinanceTabs />} />}
        />
        <Route path="finance/periods" element={<Periods />} />
        <Route path="settings" element={<Settings />} />
        <Route path="system" element={<System />} />
        <Route path="tasks" element={<Navigate to="/director/decisions" replace />} />
        <Route path="payments" element={<Moved to="/director/finance/payments" />} />
        <Route path="*" element={<Navigate to="/director" replace />} />
      </Routes>
    </Cabinet>
  );
}
