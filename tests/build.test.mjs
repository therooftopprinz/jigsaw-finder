import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build, shell } from '../scripts/build.mjs';

test('the build is complete and stamped with a version', () => {
  const out = join(mkdtempSync(join(tmpdir(), 'piecefinder-')), 'site');
  const version = build(out);
  assert.match(version, /^[0-9a-f]{12}$/);
  for (const f of shell()) assert.ok(existsSync(join(out, f)), f);
  assert.ok(readFileSync(join(out, 'sw.js'), 'utf8').includes(`'piecefinder-${version}'`));
  assert.equal(build(out), version, 'same files, same version');
});
