import { changeStudentPassword, getStudentMe } from '@online-school/api-contracts';
import { House } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useCommand } from '../../api/command';
import { refreshAll, useData } from '../../api/data';
import { AuthFrame } from '../Auth';
import { Cabinet } from '../Cabinet';
import { Form, Input } from '../form';
import { StudentHome } from './Home';

export default function StudentCabinet() {
  const me = useData('student/me', (o) => getStudentMe(o));
  // The server opens nothing else until the temporary password is replaced.
  if (me.data?.mustChangePassword || me.error?.code === 'PASSWORD_CHANGE_REQUIRED')
    return <NewPassword />;
  return (
    <Cabinet
      role="student"
      person={{ name: me.data?.displayName ?? '', caption: 'Ученик' }}
      nav={[{ to: '/student', label: 'Главная', icon: <House size={18} /> }]}
    >
      <Routes>
        <Route index element={<StudentHome me={me.data} />} />
        <Route path="*" element={<Navigate to="/student" replace />} />
      </Routes>
    </Cabinet>
  );
}

function NewPassword() {
  const command = useCommand();
  return (
    <AuthFrame title="Придумай свой пароль">
      <p className="muted">Менеджер дал временный пароль. Замени его, и кабинет откроется.</p>
      <Form
        command={command}
        button="Сохранить"
        submit={async (_, form) => {
          const text = (name: string) => String(new FormData(form).get(name) ?? '');
          const body = { currentPassword: text('current'), newPassword: text('next') };
          if (await command.run(body, (o) => changeStudentPassword(body, o), 'Пароль сохранён'))
            refreshAll();
        }}
      >
        <Input
          name="current"
          label="Временный пароль"
          type="password"
          required
          autoComplete="current-password"
        />
        <Input
          name="next"
          label="Новый пароль"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          maxLength={128}
          pattern="(?=.*[A-Za-z])(?=.*[0-9]).*"
          title="Латинские буквы и цифры"
          hint="Не короче 8 знаков, с буквами и цифрами"
        />
      </Form>
    </AuthFrame>
  );
}
