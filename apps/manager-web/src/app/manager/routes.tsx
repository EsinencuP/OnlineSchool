import { getManagerMe } from '@online-school/api-contracts';
import { GraduationCap, House, Inbox, ListTodo, Wallet } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useData } from '../../api/data';
import { Cabinet } from '../Cabinet';
import { ManagerHome } from './Home';
import { Payments } from '../Payments';
import { Leads } from './Leads';
import { Students } from './Students';
import { Tasks } from './Tasks';

export default function ManagerCabinet() {
  const me = useData('manager/me', (o) => getManagerMe(o));
  return (
    <Cabinet
      role="manager"
      person={{ name: me.data?.displayName ?? '', caption: 'Менеджер' }}
      nav={[
        { to: '/manager', label: 'Сегодня', icon: <House size={18} /> },
        { to: '/manager/tasks', label: 'Задачи', icon: <ListTodo size={18} /> },
        { to: '/manager/leads', label: 'Заявки', icon: <Inbox size={18} /> },
        { to: '/manager/students', label: 'Ученики', icon: <GraduationCap size={18} /> },
        { to: '/manager/payments', label: 'Оплаты', icon: <Wallet size={18} /> },
      ]}
    >
      <Routes>
        <Route index element={<ManagerHome />} />
        <Route path="tasks" element={<Tasks />} />
        <Route path="leads" element={<Leads />} />
        <Route path="students" element={<Students />} />
        <Route path="payments" element={<Payments role="manager" />} />
        <Route path="*" element={<Navigate to="/manager" replace />} />
      </Routes>
    </Cabinet>
  );
}
