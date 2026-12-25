import {
  getOwnOnboarding,
  getTeacherEnrollments,
  getTeacherHomework,
  getTeacherMaterials,
  getTeacherNotificationSummary,
} from '@online-school/api-contracts';
import {
  BookOpen,
  CalendarDays,
  CircleUserRound,
  ClipboardList,
  FileCheck2,
  FileText,
  House,
  PenLine,
  Percent,
  Users,
} from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { read } from '../../api/client';
import { useData } from '../../api/data';
import type { NavItem } from '../../shared/Shell';
import type { Finder } from '../../shared/Palette';
import { Avatar } from '../../shared/ui';
import { Cabinet } from '../Cabinet';
import { Ready } from '../state';
import { useUrl } from '../url';
import { TeacherCheckpoints } from './Checkpoints';
import { TeacherCommission } from './Commission';
import { useCheckpoints, useHomework, useMe, useWaiting } from './data';
import './errors';
import { TeacherHome } from './Home';
import { TeacherHomework } from './Homework';
import { TeacherJournal } from './Journal';
import { LessonWindow } from './Lesson';
import { TeacherMaterials } from './Materials';
import { TeacherNotifications } from './Notifications';
import { TeacherPapers } from './Onboarding';
import { FileSign } from './parts';
import { TeacherProfile } from './Profile';
import { PupilWindow } from './Pupil';
import { TeacherSchedule } from './Schedule';
import { TeacherStudents } from './Students';
import './teacher.css';

/** Pupils, homework and files in one search; the lists of a teacher are short enough to filter here. */
const find: Finder = async (query, signal) => {
  const has = (text: string) => text.toLowerCase().includes(query.toLowerCase());
  const [pupils, works, files] = await Promise.all([
    read((o) => getTeacherEnrollments(o), signal),
    read((o) => getTeacherHomework({ limit: 50 }, o), signal),
    read((o) => getTeacherMaterials({ limit: 50 }, o), signal),
  ]);
  if (!pupils.ok || !works.ok || !files.ok) throw new Error();
  return [
    ...pupils.value.items
      .filter((x) => has(x.studentName))
      .map((x) => ({
        id: x.enrollmentId,
        title: x.studentName,
        hint: x.subjectName,
        to: `/teacher/students?pupil=${x.enrollmentId}`,
        icon: <Avatar name={x.studentName} />,
      })),
    ...works.value.items
      .filter((x) => has(x.title) || has(x.studentName))
      .slice(0, 6)
      .map((x) => ({
        id: x.deliveryId,
        title: x.title,
        hint: `Задание, ${x.studentName}`,
        to: `/teacher/homework?open=${x.deliveryId}`,
        icon: <PenLine size={19} />,
      })),
    ...files.value.items
      .filter((x) => has(x.fileName))
      .slice(0, 6)
      .map((x) => ({
        id: x.fileId,
        title: x.fileName,
        hint: 'Материал',
        to: `/teacher/materials?open=${x.fileId}`,
        icon: <FileSign name={x.fileName} />,
      })),
  ];
};

export default function TeacherCabinet() {
  const me = useMe();
  const papers = useData('teacher/onboarding', (o) => getOwnOnboarding(o));
  const { get } = useUrl();
  const admitted = papers.data?.admitted !== false;
  const lesson = get('lesson');
  const pupil = get('pupil');
  const opening = !papers.data && !papers.error;
  const unread = useData('teacher/notifications/summary', (o) => getTeacherNotificationSummary(o));
  return (
    <Cabinet
      role="teacher"
      person={{
        name: me.data?.displayName ?? '',
        caption: 'Преподаватель',
        to: '/teacher/profile',
      }}
      search={{ placeholder: 'Ученик, задание или файл', find }}
      bell={{ count: unread.data?.unreadCount ?? 0, to: '/teacher/notifications' }}
      nav={useNav(admitted, papers.data?.missing.length ?? 0)}
    >
      <Routes>
        <Route
          index
          element={
            opening ? (
              <Ready of={papers}>{() => null}</Ready>
            ) : admitted ? (
              <TeacherHome />
            ) : (
              <TeacherPapers />
            )
          }
        />
        <Route path="schedule" element={<TeacherSchedule />} />
        <Route path="journal" element={<TeacherJournal />} />
        <Route path="students" element={<TeacherStudents />} />
        <Route path="homework" element={<TeacherHomework />} />
        <Route path="checkpoints" element={<TeacherCheckpoints />} />
        <Route path="materials" element={<TeacherMaterials />} />
        <Route path="commission" element={<TeacherCommission />} />
        <Route path="papers" element={<TeacherPapers />} />
        <Route path="notifications" element={<TeacherNotifications />} />
        <Route path="profile" element={<TeacherProfile />} />
        <Route path="*" element={<Navigate to="/teacher" replace />} />
      </Routes>
      {lesson && <LessonWindow key={lesson} id={lesson} />}
      {pupil && <PupilWindow key={pupil} id={pupil} />}
    </Cabinet>
  );
}

function useNav(admitted: boolean, missing: number): NavItem[] {
  const waiting = useWaiting();
  const homework = useHomework();
  const checkpoints = useCheckpoints();
  const now = new Date().toISOString();
  // Before the admission there are no pupils: only what can be prepared in advance is shown.
  if (!admitted)
    return [
      {
        to: '/teacher',
        label: 'Мои документы',
        short: 'Документы',
        icon: <FileCheck2 size={20} />,
        count: missing,
        tab: true,
      },
      { to: '/teacher/schedule', label: 'Расписание', icon: <CalendarDays size={20} />, tab: true },
      { to: '/teacher/materials', label: 'Материалы', icon: <BookOpen size={20} />, tab: true },
      { to: '/teacher/profile', label: 'Профиль', icon: <CircleUserRound size={20} />, tab: true },
    ];
  const reviews = checkpoints.data?.items.filter((x) => x.state === 'PENDING').length ?? 0;
  return [
    {
      to: '/teacher',
      label: 'Сегодня',
      icon: <House size={20} />,
      tab: true,
      group: 'Уроки',
    },
    { to: '/teacher/schedule', label: 'Расписание', icon: <CalendarDays size={20} />, tab: true },
    {
      to: '/teacher/journal',
      label: 'Журнал',
      icon: <ClipboardList size={20} />,
      count: waiting.data?.length ?? 0,
      urgent: !!waiting.data?.some((x) => x.reportDeadlineAt < now),
      tab: true,
    },
    {
      to: '/teacher/students',
      label: 'Ученики',
      icon: <Users size={20} />,
      tab: true,
      group: 'Ученики',
    },
    {
      to: '/teacher/homework',
      label: 'Задания',
      icon: <PenLine size={20} />,
      count: homework.data?.items.filter((x) => x.state === 'AWAITING_REVIEW').length ?? 0,
    },
    {
      to: '/teacher/checkpoints',
      label: 'Отчёты',
      icon: <FileText size={20} />,
      count: reviews,
    },
    { to: '/teacher/materials', label: 'Материалы', icon: <BookOpen size={20} /> },
    {
      to: '/teacher/commission',
      label: 'Комиссия',
      icon: <Percent size={20} />,
      group: 'Академия',
    },
    {
      to: '/teacher/papers',
      label: 'Документы',
      icon: <FileCheck2 size={20} />,
      count: missing,
    },
  ];
}
