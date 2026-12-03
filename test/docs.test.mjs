// Documentation checks for the newcomer guide ([DIB-14](../tickets/DIB-14.md)).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const docs = new URL('../docs/', import.meta.url);
const schema = JSON.parse(readFileSync(new URL('../ticket.schema.json', import.meta.url), 'utf8'));

test('the newcomer guide covers every Dibber status', () => {
  const guide = readFileSync(new URL('guide.md', docs), 'utf8');
  for (const status of schema.properties.status.enum) {
    assert.ok(guide.includes('`' + status + '`'), status);
  }
});

// docs/ is also a Grove wiki bundle ([DIB-37](../tickets/DIB-37.md)).
const pages = readdirSync(docs).filter((name) => /\.mdx?$/.test(name));
const frontmatter = (text) => text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';

test('relative Markdown links in docs resolve and stay inside docs/', () => {
  for (const file of pages) {
    const path = new URL(file, docs);
    for (const [, link] of readFileSync(path, 'utf8').matchAll(/\]\(([^\s)]+)\)/g)) {
      const target = new URL(link, path);
      if (target.protocol !== 'file:') continue;
      assert.ok(existsSync(target), `${file} links to ${link}`);
      assert.ok(target.href.startsWith(docs.href), `${file} links outside docs/ to ${link}: the wiki cannot resolve it, so use a GitHub URL`);
    }
  }
});

test('docs/ opens as a wiki, and every page has a title and a description', () => {
  const descriptor = JSON.parse(readFileSync(new URL('immediately.run.json', docs), 'utf8'));
  assert.equal(descriptor.opensWith.task, 'open-wiki');
  for (const file of pages) {
    const fm = frontmatter(readFileSync(new URL(file, docs), 'utf8'));
    assert.match(fm, /^title: \S/m, `${file} has no title`);
    assert.match(fm, /^description: \S/m, `${file} has no description`);
  }
});

test('the wiki home links every page', () => {
  const home = readFileSync(new URL('home.mdx', docs), 'utf8');
  for (const file of pages.filter((name) => name !== 'home.mdx')) {
    assert.ok(home.includes(`](${file})`), `home.mdx does not link ${file}`);
  }
});
