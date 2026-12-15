// `dibber edit`: change a filed ticket's own keys in place ([DIB-34](../tickets/DIB-34.md)).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../src/cli.mjs';
import { checkStore } from '../src/check.mjs';
import { today } from '../src/tickets.mjs';

const dibber = async (dir, ...args) => run(args, { cwd: dir, interactive: false });

async function store(prefix = 'APP') {
  const dir = join(mkdtempSync(join(tmpdir(), 'dibber-edit-')), 'app');
  execFileSync('mkdir', ['-p', dir]);
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Sam Example'], { cwd: dir });
  assert.equal((await dibber(dir, 'init', '--yes', '--prefix', prefix, '--no-agents', '--no-immediately-run')).code, 0);
  const file = (id, ext = '.md') => join(dir, 'tickets', `${id}${ext}`);
  const read = (id, ext) => readFileSync(file(id, ext), 'utf8');
  const file2 = async (title, ...args) => {
    const r = await dibber(dir, 'new', '--title', title, '--json', ...args);
    assert.equal(r.code, 0, r.stderr);
    return JSON.parse(r.stdout).id;
  };
  return { dir, file, read, file2 };
}

const ok = (r) => assert.equal(r.code, 0, r.stderr);
const clean = (dir) => {
  const { errors, warnings } = checkStore(dir);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings.filter((w) => w.rule === 'R-DIB-11'), []);
};

test('edit sets, adds and removes dependencies, and keeps the **Depends on:** line equal', async () => {
  const { dir, read, file2 } = await store();
  const a = await file2('Alpha');
  const b = await file2('Beta');
  const c = await file2('Gamma', '--depends-on', a);

  ok(await dibber(dir, 'edit', c, '--add-dependency', b, '--add-dependency', 'other:X-1'));
  assert.match(read(c), /^depends_on: \[APP-2, APP-3, other:X-1\]$/m);
  assert.match(read(c), /^\*\*Depends on:\*\* APP-2, APP-3, other:X-1\.$/m);
  clean(dir);

  ok(await dibber(dir, 'edit', c, '--remove-dependency', a, '--remove-dependency', 'other:X-1'));
  assert.match(read(c), /^depends_on: \[APP-3\]$/m);
  assert.match(read(c), /^\*\*Depends on:\*\* APP-3\.$/m);

  ok(await dibber(dir, 'edit', c, '--depends-on', ''));
  assert.match(read(c), /^depends_on: \[\]$/m);
  assert.match(read(c), /^\*\*Depends on:\*\* none\.$/m);

  ok(await dibber(dir, 'edit', c, '--depends-on', `${a},${b}`, '--note', 'both first.'));
  assert.match(read(c), /^\*\*Depends on:\*\* APP-2, APP-3\.$/m);
  const text = read(c);
  assert.match(text, /^updated: \d{4}-\d{2}-\d{2}$/m);
  assert.ok(text.includes(`_${today()}: edited \`depends_on\` \`[]\` → \`[APP-2, APP-3]\`: both first._`), text);
  assert.ok(text.trimEnd().endsWith('both first._'), 'the entry is the last under ## Status');
  clean(dir);
});

test('edit keeps how each remaining dependency was written: links, code spans, annotations', async () => {
  const { dir, file, read, file2 } = await store();
  const a = await file2('Alpha');
  const b = await file2('Beta');
  const c = await file2('Gamma', '--depends-on', `${a},${b}`, '--mdx');
  const original = read(c, '.mdx');
  const link = ['[APP-2]', '(APP-2.md)'].join(''); // assembled, so the link check does not read it as one
  writeFileSync(file(c, '.mdx'), original.replace('**Depends on:** APP-2, APP-3.', `**Depends on:** ${link} (the store and
its address), \`APP-3\`.`));
  ok(await dibber(dir, 'edit', c, '--remove-dependency', b, '--add-dependency', 'other:X-9'));
  assert.match(read(c, '.mdx'), /^\*\*Depends on:\*\* \[APP-2\]\(APP-2\.md\) \(the store and its address\), other:X-9\.$/m);
  assert.doesNotMatch(read(c, '.mdx'), /^its address/m);

  // Prose the edit cannot read as a list is left alone, and the caller is told what to fix.
  writeFileSync(file(c, '.mdx'), read(c, '.mdx').replace(/^\*\*Depends on:\*\*.*$/m, '**Depends on:** APP-2, and other:X-9 once it lands.'));
  const r = await dibber(dir, 'edit', c, '--add-dependency', b);
  ok(r);
  assert.match(r.stderr, /left as it was: make it name APP-2, other:X-9, APP-3/);
  assert.match(read(c, '.mdx'), /^\*\*Depends on:\*\* APP-2, and other:X-9 once it lands\.$/m);
  assert.match(read(c, '.mdx'), /^depends_on: \[APP-2, other:X-9, APP-3\]$/m);
});

test('edit refuses an unknown id, a self-dependency and a cycle, and changes nothing', async () => {
  const { dir, read, file2 } = await store();
  const a = await file2('Alpha');
  const b = await file2('Beta', '--depends-on', a);
  const c = await file2('Gamma', '--depends-on', b);
  const before = [a, b, c].map((id) => read(id));
  for (const [args, message] of [
    [[a, '--add-dependency', c], /cycle: APP-2 → APP-4 → APP-3 → APP-2/],
    [[a, '--add-dependency', a], /cannot depend on itself/],
    [[a, '--add-dependency', 'APP-99'], /`APP-99`, which is not a ticket in this store/],
    [[a, '--add-dependency', 'not an id'], /is not a ticket id/],
    [[a, '--remove-dependency', b], /does not depend on `APP-3`/],
    [[a, '--depends-on', b, '--add-dependency', c], /not both/],
    [[a, '--parent', 'APP-99'], /`parent` names `APP-99`/],
    [[a, '--parent', a], /its own parent/],
    [[a, '--order', 'soon'], /`order` must be a number/],
    [[a, '--type', 'saga'], /`type` must be one of/],
    [[a, '--title', '  '], /needs a title/],
    [[a, '--project', 'p', '--no-project'], /not both/],
    [[a, '--field', 'status=done'], /Dibber-owned key `status`/],
    [[a, '--field', 'project=web'], /use `dibber edit <id> --project …`/],
    [[a, '--field', 'undeclared=1'], /not declared/],
    [[a], /nothing to change/],
    [['APP-99', '--order', '1'], /no ticket `APP-99`/],
  ]) {
    const r = await dibber(dir, 'edit', ...args);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.stderr, message, args.join(' '));
  }
  assert.deepEqual([a, b, c].map((id) => read(id)), before);

  // A parent loop is refused too.
  ok(await dibber(dir, 'edit', b, '--parent', a));
  const r = await dibber(dir, 'edit', a, '--parent', b);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /already a child of `APP-2`/);
});

test('edit sets order, parent, title, description, type, tags, project, repos and not_before', async () => {
  const { dir, read, file2 } = await store();
  const a = await file2('Alpha');
  const b = await file2('Beta', '--tags', 'ui,old', '--description', 'First take.');
  execFileSync('mkdir', ['-p', join(dir, 'tickets', 'projects')]);
  writeFileSync(join(dir, 'tickets', 'projects', 'web.md'), '---\nid: web\npage: project\ntitle: Web\n---\n\nThe web app.\n');
  const r = await dibber(dir, 'edit', b, '--order', '7', '--parent', a, '--title', 'Beta, rescoped',
    '--description', 'Second take.', '--type', 'bug', '--add-tag', 'api', '--remove-tag', 'old', '--project', 'web',
    '--repos', 'acme/api,acme/web', '--not-before', '2027-01-04', '--json');
  ok(r);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.changed.map((c) => c.key).sort(), ['description', 'not_before', 'order', 'parent', 'project', 'repos', 'tags', 'title', 'type']);
  assert.deepEqual(out.notes, []);
  const text = read(b);
  assert.match(text, /^title: APP-3 — Beta, rescoped$/m);
  assert.match(text, /^description: Second take\.$/m);
  assert.match(text, /^order: 7$/m);
  assert.match(text, /^parent: APP-2$/m);
  assert.match(text, /^type: bug$/m);
  assert.match(text, /^tags: \[ui, api\]$/m);
  assert.match(text, /^project: web$/m);
  assert.match(text, /^repos: \[acme\/api, acme\/web\]$/m);
  assert.match(text, /^not_before: 2027-01-04$/m);
  assert.match(text, /`description` rewritten/);
  assert.match(text, /`title` `APP-3 — Beta` → `APP-3 — Beta, rescoped`/);
  // The frontmatter keeps Dibber's key order: new keys go where `new` would put them.
  const keys = text.split('---')[1].trim().split('\n').map((l) => l.split(':')[0]);
  assert.deepEqual(keys.slice(0, 4), ['id', 'title', 'status', 'description']);
  assert.ok(keys.indexOf('parent') < keys.indexOf('order') && keys.indexOf('order') < keys.indexOf('tags'), keys.join(' '));
  clean(dir);

  ok(await dibber(dir, 'edit', b, '--no-parent', '--no-order', '--no-type', '--no-description', '--no-project', '--no-not-before', '--tags', ''));
  const after = read(b);
  for (const key of ['parent', 'order', 'type', 'description', 'project', 'not_before']) assert.doesNotMatch(after, new RegExp(`^${key}:`, 'm'), key);
  assert.match(after, /^tags: \[\]$/m);
  clean(dir);

  // A project with no page is written, and the caller hears about it (R-DIB-10).
  const p = await dibber(dir, 'edit', a, '--project', 'mobile');
  ok(p);
  assert.match(p.stderr, /no page in the store has `page: project` and the id `mobile`/);
});

test('edit writes nothing when the ticket already says it', async () => {
  const { dir, read, file2 } = await store();
  const a = await file2('Alpha', '--project', 'web', '--order', '3');
  const before = read(a);
  const r = await dibber(dir, 'edit', a, '--project', 'web', '--order', '3', '--no-parent');
  ok(r);
  assert.match(r.stdout, /nothing changed/);
  assert.equal(read(a), before);
});

test('edit keeps a block list a block list, and leaves updated out where the store schema forbids it', async () => {
  const { dir, file, read, file2 } = await store();
  const a = await file2('Alpha');
  writeFileSync(file(a), read(a).replace(/^depends_on: \[\]$/m, 'tags:\n  - ui\ndepends_on: []'));
  ok(await dibber(dir, 'edit', a, '--add-tag', 'api'));
  assert.match(read(a), /^tags:\n {2}- ui\n {2}- api$/m);

  const keys = ['id', 'title', 'status', 'depends_on', 'tags', 'project'];
  writeFileSync(join(dir, 'tickets', 'item.schema.json'), JSON.stringify({ type: 'object', propertyNames: { enum: keys } }));
  const b = await file2('Beta');
  ok(await dibber(dir, 'edit', b, '--project', 'web'));
  assert.doesNotMatch(read(b), /^updated:/m);
  assert.deepEqual(checkStore(dir).errors.filter((e) => e.file === `tickets/${b}.md`), []);
  // A key the store schema does not allow is refused, and the file is left as it was.
  const before = read(b);
  const r = await dibber(dir, 'edit', b, '--order', '1');
  assert.equal(r.code, 2);
  assert.match(r.stderr, /would break the ticket/);
  assert.equal(read(b), before);
});

test('set --field points at edit for a key Dibber defines', async () => {
  const { dir, file2 } = await store();
  const a = await file2('Alpha');
  const r = await dibber(dir, 'set', a, '--field', 'project=web');
  assert.equal(r.code, 2);
  assert.match(r.stderr, /use `dibber edit <id> --project …`/);
  assert.match((await dibber(dir, 'set', a, '--field', 'prs=[x]')).stderr, /dibber set <id> --pr URL/);
});

// With a coordinator such as Baton: the ticket's keys are the store's to change, its progress the
// coordinator's (R-DIB-6). Editing never asks the coordinator for anything, and never touches status.
test('edit changes a coordinated ticket\'s keys without asking the coordinator or touching its status', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'dibber-edit-')), 'app');
  execFileSync('mkdir', ['-p', dir]);
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  ok(await dibber(dir, 'init', '--yes', '--prefix', 'B', '--no-agents', '--no-immediately-run'));
  const marker = join(dir, 'asked');
  const tell = `require('fs').appendFileSync(${JSON.stringify(marker)}, process.argv.slice(1).join(' ') + '\\n'); console.log('B-' + (40 + require('fs').readFileSync(${JSON.stringify(marker)}, 'utf8').split('\\n').length))`;
  writeFileSync(join(dir, '.dibber', 'config.json'), JSON.stringify({
    store: 'tickets', prefix: 'B', spec: '1.1',
    coordinator: { next: [process.execPath, '-e', tell, 'next'], status: [process.execPath, '-e', tell, 'status', '<ids>'] },
  }));
  const filed = [];
  for (const title of ['One', 'Two']) {
    const r = await dibber(dir, 'new', '--title', title, '--mdx', '--json');
    ok(r);
    filed.push(JSON.parse(r.stdout).id);
  }
  const [one, two] = filed;
  const asked = readFileSync(marker, 'utf8');
  const text = (id) => readFileSync(join(dir, 'tickets', `${id}.mdx`), 'utf8');
  assert.match(text(two), /^status: orchestrator$/m);

  ok(await dibber(dir, 'edit', two, '--depends-on', `${one},baton:B-7`, '--project', 'cli', '--order', '2', '--title', 'Two, reworded'));
  assert.equal(readFileSync(marker, 'utf8'), asked, 'edit ran no coordinator command');
  const after = text(two);
  assert.match(after, /^status: orchestrator$/m);
  assert.match(after, /^title: B-\d+ — Two, reworded$/m);
  assert.match(after, /^\*\*Depends on:\*\* B-\d+, baton:B-7\.$/m);
  assert.deepEqual(checkStore(dir).errors, []);
  assert.ok(!existsSync(join(dir, 'tickets', `${two}.md`)), 'the .mdx file stays where it is');
});
