import { getDirectorMe } from '@online-school/api-contracts';
import { Activity, House, ListTodo, Settings2, UsersRound, Wallet } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useData } from '../../api/data';
import { Cabinet } from '../Cabinet';
import { Payments } from '../Payments';
import { DirectorHome } from './Home';
import { Escalations } from './Escalations';
import { Settings } from './Settings';
import { System } from './System';
import { Team } from './Team';

export default function DirectorCabinet() {
  const me = useData('director/me', (o) => getDirectorMe(o));
  return (
    <Cabinet
      role="director"
      person={{ name: me.data?.displayName ?? '', caption: 'Руководитель' }}
      nav={[
        { to: '/director', label: 'Главная', icon: <House size={18} /> },
        { to: '/director/tasks', label: 'Переданные задачи', icon: <ListTodo size={18} /> },
        { to: '/director/team', label: 'Команда', icon: <UsersRound size={18} /> },
        { to: '/director/payments', label: 'Оплаты', icon: <Wallet size={18} /> },
        { to: '/director/settings', label: 'Настройки', icon: <Settings2 size={18} /> },
        { to: '/director/system', label: 'Работа системы', icon: <Activity size={18} /> },
      ]}
    >
      <Routes>
        <Route index element={<DirectorHome />} />
        <Route path="tasks" element={<Escalations />} />
        <Route path="team" element={<Team />} />
        <Route path="payments" element={<Payments role="director" />} />
        <Route path="settings" element={<Settings />} />
        <Route path="system" element={<System />} />
        <Route path="*" element={<Navigate to="/director" replace />} />
      </Routes>
    </Cabinet>
  );
}
