import { expect, test } from '@jest/globals';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../../docs/${path}`, import.meta.url), 'utf8');

test('every financial rule has a test or a task in the QA plan', async () => {
  const [rules, plan] = await Promise.all([
    read('finance-rules.md'),
    read('release/TESTING_AND_QA_PLAN.md'),
  ]);
  const codes = [...rules.matchAll(/^\| \**(PAY-\d+|11\.[234]\.\d+)\** \|/gm)].map((m) => m[1]);
  const section = plan.split('## Правило → код → тест')[1].split('\n## ')[0];
  const covered = [...section.matchAll(/^\| (PAY-\d+|11\.[234]\.\d+) \|.*#t\d+-\d+\).*\|$/gm)];
  expect(codes.length).toBeGreaterThan(50);
  expect(covered.map((m) => m[1]).sort()).toEqual([...codes].sort());
});
