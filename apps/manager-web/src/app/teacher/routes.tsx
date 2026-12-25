import { getOwnOnboarding, getTeacherMe } from '@online-school/api-contracts';
import { FileCheck2 } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useData } from '../../api/data';
import { Cabinet } from '../Cabinet';
import { TeacherPapers } from './Onboarding';

export default function TeacherCabinet() {
  const me = useData('teacher/me', (o) => getTeacherMe(o));
  const papers = useData('teacher/onboarding', (o) => getOwnOnboarding(o));
  return (
    <Cabinet
      role="teacher"
      person={{ name: me.data?.displayName ?? '', caption: 'Преподаватель' }}
      nav={[
        {
          to: '/teacher',
          label: 'Мои документы',
          icon: <FileCheck2 size={18} />,
          count: papers.data?.admitted ? 0 : (papers.data?.missing.length ?? 0),
        },
      ]}
    >
      <Routes>
        <Route index element={<TeacherPapers />} />
        <Route path="*" element={<Navigate to="/teacher" replace />} />
      </Routes>
    </Cabinet>
  );
}
