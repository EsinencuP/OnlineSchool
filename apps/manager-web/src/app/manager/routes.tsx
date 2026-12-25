import { getManagerMe } from '@online-school/api-contracts';
import { CalendarDays, GraduationCap, House, Inbox, ListTodo, Wallet } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useData } from '../../api/data';
import { dayKey } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Cabinet } from '../Cabinet';
import { Payments, useReceipts } from '../Payments';
import { escalated, findRecords, useDashboard, useOpenTasks } from './data';
import { ManagerHome } from './Home';
import { Leads } from './Leads';
import { Schedule } from './Schedule';
import { Students } from './Students';
import { Tasks } from './Tasks';
import './manager.css';

const SEARCH = { placeholder: 'Ученик, заявка, телефон', find: findRecords };

export default function ManagerCabinet() {
  const me = useData('manager/me', (o) => getManagerMe(o));
  const today = dayKey(useNow(60_000));
  const dashboard = useDashboard();
  const receipts = useReceipts('CHECKING');
  const tasks = useOpenTasks().data?.items.filter(
    (x) => !escalated(x) && x.approvalStatus === 'NONE' && dayKey(x.dueAt) <= today,
  );
  return (
    <Cabinet
      role="manager"
      person={{ name: me.data?.displayName ?? '', caption: 'Менеджер' }}
      search={SEARCH}
      nav={[
        { to: '/manager', label: 'Сегодня', icon: <House size={20} />, tab: true },
        {
          to: '/manager/tasks',
          label: 'Задачи',
          icon: <ListTodo size={20} />,
          count: tasks?.length ?? 0,
          urgent: tasks?.some((x) => x.isOverdue) ?? false,
          tab: true,
        },
        {
          to: '/manager/leads',
          label: 'Заявки',
          icon: <Inbox size={20} />,
          count: dashboard.data?.leads.countsByStage.NEW ?? 0,
          tab: true,
        },
        {
          to: '/manager/schedule',
          label: 'Расписание',
          short: 'Уроки',
          icon: <CalendarDays size={20} />,
          tab: true,
        },
        { to: '/manager/students', label: 'Ученики', icon: <GraduationCap size={20} /> },
        {
          to: '/manager/payments',
          label: 'Оплаты',
          icon: <Wallet size={20} />,
          count: receipts.data?.total ?? 0,
          urgent: Boolean(receipts.data?.total),
        },
      ]}
    >
      <Routes>
        <Route index element={<ManagerHome />} />
        <Route path="tasks" element={<Tasks />} />
        <Route path="leads" element={<Leads />} />
        <Route path="schedule" element={<Schedule />} />
        <Route path="students" element={<Students />} />
        <Route path="payments" element={<Payments role="manager" />} />
        <Route path="*" element={<Navigate to="/manager" replace />} />
      </Routes>
    </Cabinet>
  );
}
