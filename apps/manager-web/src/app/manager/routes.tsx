import { getManagerMe } from '@online-school/api-contracts';
import { House } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useData } from '../../api/data';
import { Cabinet } from '../Cabinet';
import { ManagerHome } from './Home';

export default function ManagerCabinet() {
  const me = useData('manager/me', (o) => getManagerMe(o));
  return (
    <Cabinet
      role="manager"
      person={{ name: me.data?.displayName ?? '', caption: 'Менеджер' }}
      nav={[{ to: '/manager', label: 'Сегодня', icon: <House size={18} /> }]}
    >
      <Routes>
        <Route index element={<ManagerHome />} />
        <Route path="*" element={<Navigate to="/manager" replace />} />
      </Routes>
    </Cabinet>
  );
}
