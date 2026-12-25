import { readFileSync } from 'node:fs';
import Ajv from 'ajv/dist/2020';
import type { Role } from '../shared/Shell';
import { createServer, type Routes } from './server';
import { createWorld } from './world';

const spec = JSON.parse(
  readFileSync(
    new URL('../../../../packages/api-contracts/openapi/openapi.json', import.meta.url),
    'utf8',
  ),
);
const ajv = new Ajv({ strict: false, validateFormats: false, allErrors: true });
ajv.addSchema({ $id: 'spec', ...spec });

/** The operation of the real API behind a demo path, e.g. `/student/lessons/{lessonId}`. */
function operation(method: string, path: string) {
  const want = `/api/v1${path.split('?')[0]}`.split('/');
  const found = Object.keys(spec.paths)
    .filter((key) => {
      const parts = key.split('/');
      return (
        parts.length === want.length && parts.every((x, i) => x.startsWith('{') || x === want[i])
      );
    })
    .sort((a, b) => a.split('{').length - b.split('{').length)
    .find((key) => spec.paths[key][method.toLowerCase()]);
  if (!found) throw new Error(`The API has no ${method} ${path}`);
  return found;
}

/** Runs a demo request and checks the answer against OpenAPI: the demo cannot promise more than the API. */
export function checkedServer(role: Role, routes: Routes, now = new Date()) {
  const server = createServer(routes, createWorld(now));
  return {
    world: server.world,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    call(method: string, path: string, body?: unknown, status?: number): any {
      const key = operation(method, path);
      const answer = server.handle(method, `/api/v1${path}`, role, body, now);
      if (status !== undefined) {
        if (answer.status !== status)
          throw new Error(`${method} ${path}: ${answer.status} ${JSON.stringify(answer.body)}`);
        if (status >= 400) return answer.body;
      } else if (answer.status >= 400)
        throw new Error(`${method} ${path}: ${answer.status} ${JSON.stringify(answer.body)}`);
      const responses = spec.paths[key][method.toLowerCase()].responses;
      const code = Object.keys(responses).find((x) => x.startsWith('2'))!;
      if (!responses[code].content) return answer.body;
      const pointer = [
        'paths',
        key,
        method.toLowerCase(),
        'responses',
        code,
        'content',
        'application/json',
        'schema',
      ]
        .map((x) => encodeURIComponent(x.replaceAll('~', '~0').replaceAll('/', '~1')))
        .join('/');
      const valid = ajv.validate({ $ref: `spec#/${pointer}` }, answer.body);
      if (!valid) throw new Error(`${method} ${path}: ${ajv.errorsText(ajv.errors)}`);
      return answer.body;
    },
  };
}
