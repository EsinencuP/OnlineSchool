import { lazy, StrictMode, Suspense } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { InvitationPage, RecoveryPage, SignInPage } from './Auth';
import { Opening, RequireRole } from './Cabinet';
import { SessionProvider, useSession } from './session';

const Director = lazy(() => import('./director/routes'));
const Manager = lazy(() => import('./manager/routes'));
const Teacher = lazy(() => import('./teacher/routes'));
const Student = lazy(() => import('./student/routes'));

function Entry() {
  const { state } = useSession();
  if (state.kind === 'loading') return <Opening />;
  if (state.kind === 'open' || state.kind === 'expired')
    return <Navigate to={`/${state.role}`} replace />;
  return <SignInPage />;
}

const router = createBrowserRouter([
  { path: '/', element: <Entry /> },
  { path: '/invite', element: <InvitationPage /> },
  { path: '/recovery', element: <RecoveryPage /> },
  ...(
    [
      ['director', <Director key="d" />],
      ['manager', <Manager key="m" />],
      ['teacher', <Teacher key="t" />],
      ['student', <Student key="s" />],
    ] as const
  ).map(([role, element]) => ({
    path: `/${role}/*`,
    element: (
      <RequireRole role={role}>
        <Suspense fallback={<Opening />}>{element}</Suspense>
      </RequireRole>
    ),
  })),
  { path: '*', element: <Navigate to="/" replace /> },
]);

export function App() {
  return (
    <StrictMode>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </StrictMode>
  );
}
