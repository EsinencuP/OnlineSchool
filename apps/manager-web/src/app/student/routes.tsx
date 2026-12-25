import { getStudentMe, getStudentUnreadNotificationCount } from '@online-school/api-contracts';
import { BookOpen, CalendarDays, House, PenLine, Route as RouteIcon, Ticket } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { refreshAll, useData } from '../../api/data';
import { AuthFrame } from '../Auth';
import { Cabinet } from '../Cabinet';
import { needsWork, useHomework } from './data';
import { StudentHome } from './Home';
import { StudentHomework } from './Homework';
import { StudentLessons } from './Lessons';
import { StudentMaterials } from './Materials';
import { StudentNotifications } from './Notifications';
import { StudentPath } from './Path';
import { StudentPlan } from './Plan';
import { NewPasswordForm, StudentProfile } from './Profile';
import { StudentReports } from './Reports';
import './student.css';

export default function StudentCabinet() {
  const me = useData('student/me', (o) => getStudentMe(o));
  // The server opens nothing else until the temporary password is replaced.
  if (me.data?.mustChangePassword || me.error?.code === 'PASSWORD_CHANGE_REQUIRED')
    return (
      <AuthFrame title="Придумай свой пароль">
        <p className="muted">Менеджер дал временный пароль. Замени его, и кабинет откроется.</p>
        <NewPasswordForm first done={refreshAll} />
      </AuthFrame>
    );
  return <Open me={me.data} />;
}

function Open({ me }: { me: Parameters<typeof StudentHome>[0]['me'] }) {
  const homework = useHomework();
  const unread = useData('student/notifications/count', (o) =>
    getStudentUnreadNotificationCount(o),
  );
  const todo = homework.data?.items.filter(needsWork) ?? [];
  return (
    <Cabinet
      role="student"
      person={{
        name: me?.displayName ?? '',
        caption: 'Профиль',
        avatar: me?.avatarUrl ?? null,
        to: '/student/profile',
      }}
      search={{ placeholder: 'Раздел кабинета' }}
      bell={{ count: unread.data?.unreadCount ?? 0, to: '/student/notifications' }}
      nav={[
        { to: '/student', label: 'Главная', icon: <House size={20} />, tab: true },
        {
          to: '/student/lessons',
          label: 'Расписание',
          icon: <CalendarDays size={20} />,
          tab: true,
        },
        {
          to: '/student/homework',
          label: 'Задания',
          icon: <PenLine size={20} />,
          count: todo.length,
          urgent: todo.some((x) => x.isLate),
          tab: true,
        },
        {
          to: '/student/path',
          label: 'Путь знаний',
          short: 'Путь',
          icon: <RouteIcon size={20} />,
          tab: true,
        },
        { to: '/student/materials', label: 'Материалы', icon: <BookOpen size={20} /> },
        { to: '/student/plan', label: 'Мои занятия', short: 'Занятия', icon: <Ticket size={20} /> },
      ]}
    >
      <Routes>
        <Route index element={<StudentHome me={me} />} />
        <Route path="lessons" element={<StudentLessons />} />
        <Route path="homework" element={<StudentHomework />} />
        <Route path="path" element={<StudentPath />} />
        <Route path="reports" element={<StudentReports />} />
        <Route path="materials" element={<StudentMaterials />} />
        <Route path="plan" element={<StudentPlan />} />
        <Route path="notifications" element={<StudentNotifications />} />
        <Route path="profile" element={<StudentProfile me={me} />} />
        <Route path="*" element={<Navigate to="/student" replace />} />
      </Routes>
    </Cabinet>
  );
}
