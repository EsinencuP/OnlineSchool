import { beforeAll, expect, test } from '@jest/globals';
import { readFile } from 'node:fs/promises';
import { documentUrl, embed, operations, render } from '../../scripts/access-matrix.mjs';

let rows;
beforeAll(async () => {
  rows = await operations();
});

test('every operation of the HTTP contract has an access rule', async () => {
  const contract = JSON.parse(
    await readFile(
      new URL('../../packages/api-contracts/openapi/openapi.json', import.meta.url),
      'utf8',
    ),
  );
  const documented = Object.entries(contract.paths).flatMap(([path, methods]) =>
    Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`),
  );
  expect(rows.map((row) => `${row.method} ${row.path}`).sort()).toEqual(documented.sort());
  expect(rows.filter((row) => row.closed || (!row.isPublic && !row.allowed.length))).toEqual([]);
});

// The director reads any teacher's sheet here; the service limits a teacher to their own.
const SHARED = ['/api/v1/teacher/{id}/payroll'];

test('cabinet operations admit only their own role', () => {
  const owner = {
    director: 'DIRECTOR',
    manager: 'MANAGER',
    teacher: 'TEACHER',
    student: 'STUDENT',
  };
  for (const row of rows) {
    const role = owner[row.path.split('/')[3]];
    if (role && !SHARED.includes(row.path))
      expect({ path: row.path, allowed: row.allowed }).toEqual({ path: row.path, allowed: [role] });
  }
});

test('docs/access-matrix.md matches the running code', async () => {
  const document = await readFile(documentUrl, 'utf8');
  expect(document).toBe(embed(document, render(rows)));
});
