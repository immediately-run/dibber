// The spec's version is stated in one place per file, and they agree ([DIB-38](../tickets/DIB-38.md)).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SPEC_VERSION } from '../src/store.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('SPEC.md, both schemas and SPEC_HISTORY.md state the version this dibber implements', () => {
  assert.match(SPEC_VERSION, /^\d+\.\d+$/);
  assert.match(read('SPEC.md'), new RegExp(`^\\*\\*Version:\\*\\* ${SPEC_VERSION.replace('.', '\\.')} ·`, 'm'));
  for (const schema of ['ticket.schema.json', 'config.schema.json']) {
    const { $id, title } = JSON.parse(read(schema));
    assert.equal($id, `https://raw.githubusercontent.com/immediately-run/dibber/spec-v${SPEC_VERSION}/${schema}`, schema);
    assert.ok(title.startsWith(`Dibber ${SPEC_VERSION} — `), schema);
  }
  const newest = read('SPEC_HISTORY.md').match(/^## (\d+\.\d+) — \d{4}-\d{2}-\d{2}$/m);
  assert.equal(newest?.[1], SPEC_VERSION, 'the newest SPEC_HISTORY.md entry is the current version');
  assert.match(read('SPEC_HISTORY.md'), new RegExp(`\`spec-v${SPEC_VERSION.replace('.', '\\.')}\``));
});

test('this repository follows the current spec version', () => {
  assert.equal(JSON.parse(read('.dibber/config.json')).spec, SPEC_VERSION);
});
