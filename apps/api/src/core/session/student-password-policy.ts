import type { HttpRequest } from '../http.js';
export function studentPasswordChangeRoute(
  req: Pick<HttpRequest, 'method' | 'originalUrl'>,
): boolean {
  const path = (req.originalUrl.split('?')[0] ?? '').toLowerCase().replace(/\/+$/, '');
  return (
    ['POST', 'PATCH'].includes(req.method ?? '') &&
    path === '/api/v1/student/security/change-password'
  );
}
/** The cabinet needs its session and a CSRF token before it can replace a temporary password. */
export function studentSessionRoute(req: Pick<HttpRequest, 'method' | 'originalUrl'>): boolean {
  const path = (req.originalUrl.split('?')[0] ?? '').toLowerCase().replace(/\/+$/, '');
  return (
    (['GET', 'DELETE'].includes(req.method ?? '') && path === '/api/v1/auth/session') ||
    (req.method === 'GET' && path === '/api/v1/auth/csrf')
  );
}
