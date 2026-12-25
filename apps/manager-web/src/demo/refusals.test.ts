import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const sources = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((x) => x.endsWith('.ts') && !x.endsWith('.test.ts'))
    .map((x) => readFileSync(join(dir, x), 'utf8'))
    .join('\n');

describe('refusals of the demo', () => {
  it('uses only the codes that the API really sends', () => {
    const api = sources(at('../../../api/src'));
    const codes = [...sources(at('.')).matchAll(/refuse\(\s*\d+,\s*'([A-Z_]+)'/g)].map(
      (x) => x[1]!,
    );
    expect(codes.length).toBeGreaterThan(50);
    expect([...new Set(codes)].filter((x) => !api.includes(`'${x}'`))).toEqual([]);
  });
});
