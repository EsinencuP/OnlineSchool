import type { Role } from '../shared/Shell';
import { createWorld, type World } from './world';

/**
 * Synthetic API of the demo build. The cabinets are the real ones; only the answers to `/api/v1/*`
 * come from here instead of the network. Shapes are checked against OpenAPI in `*.test.ts`.
 */
class Refusal extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(code);
  }
}
/** Ends a handler with the refusal the real API would send. */
export function refuse(status: number, code: string, details?: Record<string, unknown>): never {
  // The one place where the demo throws: `handle` below turns it into an HTTP answer.
  // eslint-disable-next-line no-restricted-syntax
  throw new Refusal(status, code, details);
}
/** A command that is outside the demo: the person is told so, nothing pretends to be saved. */
export const DEMO_ONLY = 'DEMO_ONLY';
export const notInDemo = (): never => refuse(422, DEMO_ONLY);
export const notFound = (): never => refuse(404, 'NOT_FOUND');

export interface Call {
  world: World;
  role: Role;
  params: Record<string, string>;
  query: URLSearchParams;
  // The body is checked by the forms of the cabinets; the demo reads the fields it needs.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  now: Date;
}
export type Handler = (call: Call) => unknown;
/** Keys look like `GET /student/lessons/:lessonId`, without the `/api/v1` prefix. */
export type Routes = Record<string, Handler>;

const PREFIX = '/api/v1';
const ROLE_KEY = 'demo-role';
const WORLD_KEY = 'demo-world';

interface Compiled {
  method: string;
  path: RegExp;
  names: string[];
  handler: Handler;
}
const compile = (routes: Routes): Compiled[] =>
  Object.entries(routes)
    .map(([key, handler]) => {
      const [method = '', path = ''] = key.split(' ');
      const names = [...path.matchAll(/:(\w+)/g)].map((x) => x[1]!);
      return {
        method,
        names,
        handler,
        path: new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`),
      };
    })
    // `/lessons/upcoming` goes before `/lessons/:lessonId`.
    .sort((a, b) => a.names.length - b.names.length);

export interface Answer {
  status: number;
  body: unknown;
}

export function createServer(routes: Routes, world: World) {
  const table = compile(routes);
  return {
    world,
    handle(method: string, url: string, role: Role, body?: unknown, now = new Date()): Answer {
      const { pathname, searchParams } = new URL(url, 'http://demo');
      const path = pathname.replace(PREFIX, '');
      for (const route of table) {
        const match = route.method === method && route.path.exec(path);
        if (!match) continue;
        const params = Object.fromEntries(
          route.names.map((name, i) => [name, decodeURIComponent(match[i + 1]!)]),
        );
        try {
          const answer = route.handler({ world, role, params, query: searchParams, body, now });
          return { status: answer === undefined ? 204 : 200, body: answer };
        } catch (error) {
          if (!(error instanceof Refusal)) {
            console.error(error);
            return { status: 500, body: { code: 'INTERNAL_ERROR', message: String(error) } };
          }
          return {
            status: error.status,
            body: { code: error.code, message: error.code, details: error.details ?? {} },
          };
        }
      }
      const status = method === 'GET' ? 404 : 422;
      return { status, body: { code: DEMO_ONLY, message: DEMO_ONLY } };
    },
  };
}

export const demoRole = () => sessionStorage.getItem(ROLE_KEY) as Role | null;
export function enterAs(role: Role | null) {
  if (role) sessionStorage.setItem(ROLE_KEY, role);
  else sessionStorage.removeItem(ROLE_KEY);
  window.location.assign(role ? `/${role}` : '/');
}
export function resetDemo() {
  sessionStorage.removeItem(WORLD_KEY);
  window.location.reload();
}

function restore(): World {
  try {
    const saved = JSON.parse(sessionStorage.getItem(WORLD_KEY) ?? 'null') as World | null;
    // Times are relative to the moment of creation, so yesterday's world is not reused.
    if (saved && saved.day === new Date().toDateString()) return saved;
  } catch {
    // A broken copy is replaced by a new one.
  }
  return createWorld(new Date());
}

const session = (role: Role) => ({
  account: {
    id: `00000000-0000-4000-8000-0000000000${{ director: '01', manager: '02', teacher: '03', student: '04' }[role]}`,
    kind: role === 'student' ? 'STUDENT' : role === 'teacher' ? 'TEACHER' : 'STAFF',
    roles: [role.toUpperCase()],
  },
  mfa_completed: true,
  recovery_only: false,
  expires_at: new Date(Date.now() + 8 * 3600_000).toISOString(),
});

/** Replaces `fetch` for the API only; everything else still goes to the network. */
export function installDemo(routes: Routes, delay = 140) {
  // A link into a cabinet opens that cabinet: the demo has nobody to sign in.
  const linked = window.location.pathname.split('/')[1] ?? '';
  if (['director', 'manager', 'teacher', 'student'].includes(linked))
    sessionStorage.setItem(ROLE_KEY, linked);
  const server = createServer(routes, restore());
  const network = window.fetch.bind(window);
  const json = (status: number, body: unknown) =>
    new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (url.hostname === UPLOAD_HOST) return new Response(null, { status: 200 });
    if (!url.pathname.startsWith('/api/')) return network(input, init);
    await new Promise((done) => setTimeout(done, delay));
    if (init?.signal?.aborted) return Promise.reject(init.signal.reason);
    const method = init?.method ?? 'GET';
    const role = demoRole();
    if (url.pathname === `${PREFIX}/auth/csrf`) return json(200, { csrfToken: 'demo' });
    if (url.pathname === `${PREFIX}/auth/session`) {
      if (method === 'DELETE') {
        sessionStorage.removeItem(ROLE_KEY);
        return json(204, undefined);
      }
      return role ? json(200, session(role)) : json(401, { code: 'SESSION_REQUIRED' });
    }
    if (!role) return json(401, { code: 'SESSION_REQUIRED' });
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const answer = server.handle(method, url.href, role, body);
    if (method !== 'GET') {
      try {
        sessionStorage.setItem(WORLD_KEY, JSON.stringify(server.world));
      } catch {
        // Without storage the changes live until the page is reloaded.
      }
    }
    return json(answer.status, answer.body);
  };
}

export const UPLOAD_HOST = 'files.demo.invalid';
/** A text file made on the spot: the demo has no storage and no documents of real people. */
export const demoFile = (name: string) =>
  URL.createObjectURL(
    new Blob([`${name}\n\nДемонстрационный файл 2K Academy.`], {
      type: 'text/plain;charset=utf-8',
    }),
  );

/** Page of a list the way the API returns it. */
export function pageOf<T>(all: T[], query: URLSearchParams) {
  const page = Number(query.get('page') ?? 1);
  const pageSize = Number(query.get('pageSize') ?? 20);
  return {
    items: all.slice((page - 1) * pageSize, page * pageSize),
    total: all.length,
    page,
    pageSize,
  };
}
/** Cursor lists: the cursor is simply the next index. */
export function cursorOf<T>(all: T[], query: URLSearchParams, limit = 25) {
  const from = Number(query.get('cursor') ?? 0);
  const size = Number(query.get('limit') ?? limit);
  const next = from + size;
  return {
    items: all.slice(from, next),
    nextCursor: next < all.length ? String(next) : null,
  };
}
