// tickets.mjs — write tickets: file a new one, change its status, close it.
// Tickets: [DIB-7](../tickets/DIB-7.md), [DIB-2](../tickets/DIB-2.md), [DIB-24](../tickets/DIB-24.md).
// Every write changes one ticket's own file in place (R-DIB-2, R-DIB-7). Nothing here touches
// git's index: the person or agent doing the work stages and commits the ticket with the work,
// like any other file they changed.

import { randomInt } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { Document, isMap, isSeq, parseDocument, visit } from 'yaml';
import { readStore, splitFrontmatter, rel, LIVE, CLOSED, CLOSED_WITHDRAWN, COORDINATED, STATUSES, hasCoordinator, takesAnyPrefix, ID_RE, QUALIFIED_RE, idNumber, asList, byOrderThenId } from './store.mjs';
import { checkStore, TICKET_SCHEMA, schemaAllowsKey, schemaDeclaresKey, schemaForKey, schemaKeyOrder } from './check.mjs';
import { coordinatorStates, describeFailure } from './coordinator.mjs';

export class Refusal extends Error {}

export const today = () => new Date().toISOString().slice(0, 10);

function git(root, ...args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

/** Ids already taken on other branches (local and remote-tracking), for R-DIB-4's allocation. */
function idsOnBranches(root, storeRel) {
  const refs = git(root, 'for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes');
  if (!refs) return [];
  const ids = [];
  for (const ref of refs.split('\n').filter(Boolean)) {
    const files = git(root, 'ls-tree', '-r', '--name-only', ref, '--', storeRel);
    if (!files) continue;
    for (const f of files.split('\n')) {
      const id = basename(f).replace(/\.mdx?$/, '');
      if (id !== basename(f) && ID_RE.test(id)) ids.push(id);
    }
  }
  return ids;
}

/** The store's prefix: the settings', else the one its ids share (R-DIB-14). */
export function storePrefix(store) {
  if (store.settings.prefix) return store.settings.prefix;
  const counts = new Map();
  for (const t of store.tickets) {
    const p = String(t.meta.id).split('-')[0];
    counts.set(p, (counts.get(p) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!best) throw new Refusal('the store has no tickets and .dibber/config.json names no prefix; run `dibber init` or add `"prefix"` to .dibber/config.json');
  return best[0];
}

// Accept a reservation only if it is a free id in this store ([DIB-33](../tickets/DIB-33.md)).
// A coordinated store takes any well-formed id; others need the store's prefix ([DIB-41](../tickets/DIB-41.md)).
// An id that differs from a taken one only in case is taken too: the two files would collide on a
// case-insensitive file system.
function reservedId(root, store, id) {
  if (!ID_RE.test(id)) throw new Refusal(`invalid reserved id \`${id}\``);
  if (!takesAnyPrefix(store.settings) && id.split('-')[0] !== storePrefix(store)) {
    throw new Refusal(`invalid reserved id \`${id}\` for prefix \`${storePrefix(store)}\``);
  }
  const folded = id.toLowerCase();
  const taken = [...store.tickets.map((t) => String(t.meta.id)), ...idsOnBranches(root, store.storeRel),
    ...(existsSync(store.storeDir) ? readdirSync(store.storeDir).map((name) => name.replace(/\.mdx?$/, '')) : [])];
  if (taken.some((other) => other.toLowerCase() === folded)) {
    throw new Refusal(`ticket id \`${id}\` is already taken`);
  }
  return id;
}

function coordinatorId(root, store, coordinator, external) {
  const argv = coordinator?.next;
  if (!Array.isArray(argv) || !argv[0] || !argv.every((arg) => typeof arg === 'string')) {
    throw new Refusal('coordinator.next must be an executable and its arguments');
  }
  // The prefix only when it is needed: a coordinator that prints whole ids needs none (DIB-41).
  const prefixOf = () => storePrefix(store);
  const [command, ...args] = argv.map((arg) => (arg.includes('<prefix>') ? arg.replaceAll('<prefix>', prefixOf()) : arg));
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const env = { ...process.env, DIBBER_CLIENT: `dibber/${version}`, DIBBER_COORDINATOR_PROTOCOL: external ? '2' : '1' };
  if (external) env.DIBBER_EXECUTION = 'external';
  else delete env.DIBBER_EXECUTION;
  let output;
  try {
    output = execFileSync(command, args, {
      cwd: root, env, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    throw new Refusal(`the coordinator failed to allocate a ticket id: it ${describeFailure(err)}${external ? '' : '; pass --offline to use local allocation'}`);
  }
  if (external) {
    let answer;
    try { answer = JSON.parse(output); } catch { /* A protocol 1 id cannot acknowledge exclusion. */ }
    if (answer?.execution !== 'external' || typeof answer.id !== 'string' || !ID_RE.test(answer.id)) {
      throw new Refusal('the coordinator did not confirm an external reservation with a whole ticket id');
    }
    return reservedId(root, store, answer.id);
  }
  // The last line is a whole id, taken as it is, or a bare number, which gets the prefix (DIB-41).
  const last = output.trimEnd().split(/\r?\n/).at(-1).trim();
  if (/^[0-9]+$/.test(last)) return reservedId(root, store, `${prefixOf()}-${last}`);
  if (ID_RE.test(last)) return reservedId(root, store, last);
  throw new Refusal('the coordinator must print a ticket id or a decimal ticket number on its last line');
}

/** Allocate a free numeric or random id across the store and known branches ([DIB-26](../tickets/DIB-26.md)). */
export function nextId(root, store) {
  const prefix = storePrefix(store);
  const taken = new Set([...store.tickets.map((t) => String(t.meta.id)), ...idsOnBranches(root, store.storeRel)]);
  if (store.settings.raw?.ids === 'random') {
    const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let id;
    do {
      const suffix = alphabet[randomInt(26)] + Array.from({ length: 11 }, () => alphabet[randomInt(36)]).join('');
      id = `${prefix}-${suffix}`;
    } while (taken.has(id) || existsSync(join(root, store.storeRel, `${id}.md`)) || existsSync(join(root, store.storeRel, `${id}.mdx`)));
    return id;
  }
  const numbers = [...taken]
    .filter((id) => id.split('-')[0] === prefix)
    .map(idNumber)
    .filter(Number.isFinite);
  return `${prefix}-${(numbers.length ? Math.max(...numbers) : 0) + 1}`;
}

export function frontmatterYaml(obj) {
  const doc = new Document(obj);
  visit(doc, { Seq(_, node) { node.flow = true; } });
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false });
}

/** The store's own `item.schema.json`, or `{}` when it has none (R-DIB-3). */
function storeSchema(store) {
  const path = join(store.storeDir, 'item.schema.json');
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Refusal("the store's item.schema.json does not load");
  }
}

// Dibber writes these itself; a store schema's default never stands in for them.
const OWN_KEYS = new Set(['id', 'title', 'status', 'page']);

/** The keys the store schema requires that `meta` lacks and that the schema gives a `default`
 *  for, with those defaults ([DIB-43](../tickets/DIB-43.md)). A required key with no default is
 *  left for the check to refuse. */
export function schemaDefaults(store, meta) {
  const schema = storeSchema(store);
  const out = {};
  for (const key of Array.isArray(schema?.required) ? schema.required : []) {
    if (OWN_KEYS.has(key) || Object.hasOwn(meta, key)) continue;
    const property = schema.properties?.[key];
    if (property && typeof property === 'object' && Object.hasOwn(property, 'default')) out[key] = structuredClone(property.default);
  }
  return out;
}

// Only declared keys are writable through --field ([DIB-33](../tickets/DIB-33.md)).
function extensionFields(store, entries, readerOnly = false) {
  const schema = storeSchema(store);
  const fields = new Map();
  for (const entry of entries ?? []) {
    const separator = entry.indexOf('=');
    if (separator < 1) throw new Refusal('--field expects key=value');
    const key = entry.slice(0, separator);
    const builtIn = Object.hasOwn(TICKET_SCHEMA.properties, key);
    if (key === 'id' || key === 'status' || key === 'page') {
      throw new Refusal(`--field cannot write Dibber-owned key \`${key}\``);
    }
    if (readerOnly && builtIn) {
      const how = { prs: 'dibber set <id> --pr URL', assignee: 'dibber claim <id> --as NAME', updated: 'dibber edit <id> …, which moves it to today' }[key]
        ?? `dibber edit <id> --${key.replace(/_/g, '-')} …`;
      throw new Refusal(`--field cannot write Dibber-owned key \`${key}\`; use \`${how}\``);
    }
    if (!builtIn && !schemaDeclaresKey(schema, key)) {
      throw new Refusal(`--field key \`${key}\` is not declared in the ticket schema`);
    }
    const source = entry.slice(separator + 1);
    const doc = parseDocument(source);
    if (doc.errors.length) throw new Refusal(`--field \`${key}\` is not valid YAML`);
    let value;
    try {
      value = source === '' ? '' : doc.toJS();
    } catch {
      throw new Refusal(`--field \`${key}\` is not valid YAML`);
    }
    fields.set(key, asSchemaSays(schemaForKey(schema, key), value, source));
  }
  return { fields, keys: schemaKeyOrder(schema) };
}

// A value YAML reads as a number, a boolean or null, where the store schema says the key holds
// text, is the text as given: `--field course=2026` writes `"2026"`, not 2026.
const SCALAR = new Set(['number', 'boolean']);
function textOnly(sub) {
  if (!sub || typeof sub !== 'object') return false;
  if (Array.isArray(sub.enum)) return sub.enum.length > 0 && sub.enum.every((v) => typeof v === 'string');
  if (typeof sub.const === 'string') return true;
  const types = Array.isArray(sub.type) ? sub.type : [sub.type];
  return types.includes('string') && !types.some((t) => ['number', 'integer', 'boolean', 'null', 'array', 'object'].includes(t));
}
function asSchemaSays(sub, value, source) {
  if (textOnly(sub) && (SCALAR.has(typeof value) || value === null)) return source;
  if (Array.isArray(value) && sub?.type === 'array' && textOnly(sub.items)) {
    return value.map((v) => (SCALAR.has(typeof v) ? String(v) : v));
  }
  return value;
}

/** Store keys to remove (`dibber edit --unset KEY`): declared by the store schema, never one of
 *  Dibber's, which have their own `--no-…` options. */
function unsetKeys(store, names) {
  const schema = storeSchema(store);
  for (const key of names ?? []) {
    if (Object.hasOwn(TICKET_SCHEMA.properties, key) || key === 'page') {
      const flag = ['description', 'parent', 'order', 'type', 'project', 'not_before'].includes(key) ? `--no-${key.replace(/_/g, '-')}` : null;
      throw new Refusal(`--unset cannot remove Dibber-owned key \`${key}\`${flag ? `; use \`dibber edit <id> ${flag}\`` : ''}`);
    }
    if (!schemaDeclaresKey(schema, key)) throw new Refusal(`--unset key \`${key}\` is not declared in the ticket schema`);
  }
  return [...new Set(names ?? [])];
}

// A store schema that lists `id` orders the whole frontmatter (DIB-33). One that declares only
// its own keys puts them after Dibber's, so `id`, `title` and `status` lead ([DIB-40](../tickets/DIB-40.md)).
function orderFields(meta, keys) {
  const dibber = Object.keys(meta).filter((key) => Object.hasOwn(TICKET_SCHEMA.properties, key));
  const order = keys.includes('id') ? keys : [...dibber, ...keys];
  return Object.fromEntries([...new Set([...order, ...Object.keys(meta)])]
    .filter((key) => Object.hasOwn(meta, key)).map((key) => [key, meta[key]]));
}

// Share the writer's ID allocation policy with the import command ([DIB-16](../tickets/DIB-16.md)).
export function allocateTicketId(root, store, { id, offline, external } = {}) {
  const coordinator = store.settings.raw?.coordinator;
  if (external && (id !== undefined || offline || !coordinator?.next)) {
    throw new Refusal('--external needs coordinator.next and cannot be combined with --offline or --id');
  }
  if (id !== undefined) return reservedId(root, store, id);
  return coordinator !== undefined && !offline
    ? coordinatorId(root, store, coordinator, external)
    : nextId(root, store);
}

/** File a new ticket ([DIB-33](../tickets/DIB-33.md)). */
export function newTicket(root, opts) {
  const store = readStore(root);
  if (!store.exists) throw new Refusal(`there is no store at \`${store.storeRel}/\`; run \`dibber init\` first`);
  if (!opts.title) throw new Refusal('a ticket needs a title: --title "what to do"');
  const { fields, keys } = extensionFields(store, opts.fields);
  const coordinator = store.settings.raw?.coordinator;
  const offline = opts.id === undefined && opts.offline && coordinator !== undefined;
  let suppliedBody = opts.body;
  if (opts.bodyFile !== undefined) {
    try {
      suppliedBody = readFileSync(opts.bodyFile, 'utf8');
    } catch (error) {
      throw new Refusal(`cannot read --body-file: ${error.message}`);
    }
  }
  const coordinated = hasCoordinator(store.settings);
  const initial = opts.status ?? (coordinated ? COORDINATED : 'available');
  if (opts.external && initial !== COORDINATED) throw new Refusal('--external needs a coordinator and status: orchestrator');
  if (![...LIVE, COORDINATED].includes(initial)) throw new Refusal(`a new ticket's status is one of ${[...LIVE, COORDINATED].join(', ')}`);
  if (initial === COORDINATED && !coordinated) throw new Refusal(`\`${COORDINATED}\` needs a \`coordinator\` in .dibber/config.json`);
  const id = allocateTicketId(root, store, opts);
  const dependsOn = asList(opts.dependsOn);
  for (const d of dependsOn) {
    if (!ID_RE.test(d) && !QUALIFIED_RE.test(d)) throw new Refusal(`\`${d}\` is not a ticket id`);
    if (ID_RE.test(d) && !store.tickets.some((t) => t.meta.id === d)) throw new Refusal(`\`depends_on\` names \`${d}\`, which is not a ticket in this store`);
  }
  if (opts.parent && !store.tickets.some((t) => t.meta.id === opts.parent)) throw new Refusal(`\`parent\` names \`${opts.parent}\`, which is not a ticket in this store`);
  let meta = { id, title: `${id} — ${opts.title}`, status: initial };
  if (opts.description) meta.description = opts.description;
  meta.depends_on = dependsOn;
  if (opts.parent) meta.parent = opts.parent;
  if (opts.order !== undefined) meta.order = Number(opts.order);
  if (opts.tags?.length) meta.tags = asList(opts.tags);
  if (opts.project) meta.project = opts.project;
  if (opts.assignee) meta.assignee = opts.assignee;

  const given = { ...meta, ...Object.fromEntries(fields) };
  meta = orderFields({ ...given, ...schemaDefaults(store, given) }, keys);

  const date = today();
  const brief = opts.brief ? `**Brief:** ${opts.brief}\n` : '';
  const criteria = asList(opts.criteria);
  const body =
    suppliedBody ??
    [
      `${brief}**Depends on:** ${dependsOn.length ? dependsOn.join(', ') + '.' : 'none.'}`,
      '',
      '### Why',
      '',
      opts.why || '_Why this matters, in a sentence or two._',
      '',
      '### What to build',
      '',
      opts.what || '_What done looks like._',
      '',
      '### Exit criteria',
      '',
      ...(criteria.length ? criteria.map((c) => `- [ ] ${c}`) : ['- [ ] _a check that passes when this is done, such as a test or a command_']),
    ].join('\n');
  const status = /^## Status[ \t]*\r?$/m.test(body) ? '' :
    `${body.endsWith('\n\n') ? '' : body.endsWith('\n') ? '\n' : '\n\n'}## Status\n\n_filed ${date}._\n`;
  const text = `---\n${frontmatterYaml(meta)}---\n\n${body}${status}`;
  const ext = opts.mdx ? '.mdx' : '.md';
  const path = join(store.storeDir, `${id}${ext}`);
  writeChecked(root, path, text, { create: true });
  return { id, file: rel(root, path), ...(offline && { offline: true }), ...(opts.external && { external: true }) };
}

/** Find a ticket by id, open or closed. */
export function findTicket(store, id) {
  const t = store.tickets.find((x) => x.meta.id === id);
  if (!t) throw new Refusal(`there is no ticket \`${id}\` in \`${store.storeRel}/\``);
  return t;
}

/** What satisfies a dependency (R-DIB-8): done, or superseded, whose work goes on in the
 *  ticket that replaced it ([DIB-20](../tickets/DIB-20.md)). */
export const SATISFIES_DEPENDENCY = ['done', 'superseded'];

/**
 * Ready: live, available, and every local dependency done or superseded (R-DIB-8). A coordinated
 * ticket is ready only when `states`, the coordinator's answers, say so; a dependency on one
 * holds until they say it is closed.
 */
export function readiness(store, t, states = new Map()) {
  const waits = [];
  if (t.meta.status === COORDINATED) {
    const s = states.get(t.meta.id);
    return { ready: s !== undefined && !s.closed && s.state === 'ready', waits };
  }
  for (const d of asList(t.meta.depends_on)) {
    if (QUALIFIED_RE.test(d)) {
      waits.push({ id: d, why: 'in another repository' });
      continue;
    }
    const dep = store.tickets.find((x) => x.meta.id === d);
    if (!dep) waits.push({ id: d, why: 'not found' });
    else if (dep.meta.status === COORDINATED) {
      const s = states.get(d);
      if (!s?.closed) waits.push({ id: d, why: s?.state ?? 'coordinated' });
    } else if (!SATISFIES_DEPENDENCY.includes(dep.meta.status)) waits.push({ id: d, why: dep.meta.status });
  }
  return { ready: t.meta.status === 'available' && waits.length === 0, waits };
}

function appendStatus(body, line) {
  const trimmed = body.trimEnd();
  if (/^## Status\s*$/m.test(trimmed)) return `${trimmed}\n\n${line}\n`;
  return `${trimmed}\n\n## Status\n\n${line}\n`;
}

/**
 * Write `text` to `path`, then put the file back as it was (or remove a new one) and refuse if
 * the ticket no longer checks. The file is written in place: never moved, never staged.
 */
function writeChecked(root, path, text, { create = false } = {}) {
  const before = existsSync(path) ? readFileSync(path, 'utf8') : null;
  mkdirSync(dirname(path), { recursive: true });
  try {
    writeFileSync(path, text, { flag: create ? 'wx' : 'w' });
  } catch (error) {
    if (create && error.code === 'EEXIST') throw new Refusal(`ticket file \`${rel(root, path)}\` already exists`);
    throw error;
  }
  const file = rel(root, path);
  const { errors, store } = checkStore(root);
  const schema = rel(root, join(store.storeDir, 'item.schema.json'));
  const mine = errors.filter((e) => e.file === file || e.file === schema);
  if (mine.length) {
    if (before === null) rmSync(path, { force: true });
    else writeFileSync(path, before);
    throw new Refusal(`the change would break the ticket:\n${mine.map((e) => `  ${e.rule}: ${e.message}`).join('\n')}`);
  }
}

/**
 * Change a ticket's status, in place (R-DIB-2): closing it changes the status, never the path
 * ([DIB-24](../tickets/DIB-24.md)).
 * A closed ticket is not reopened. Returns `{ id, file, status }`.
 */
export function setStatus(root, id, status, opts = {}) {
  if (status !== undefined && !STATUSES.includes(status)) throw new Refusal(`\`${status}\` is not a Dibber status: ${STATUSES.join(', ')}`);
  const store = readStore(root);
  const t = findTicket(store, id);
  if (t.closed) throw new Refusal(`\`${id}\` is closed (\`${t.meta.status}\`); file a new ticket instead of reopening it`);
  if (t.meta.status === COORDINATED && status !== undefined && status !== COORDINATED && !CLOSED_WITHDRAWN.includes(status)) {
    throw new Refusal(`\`${id}\` is coordinated: its progress and closure are the coordinator's to record. The store may still say ${CLOSED_WITHDRAWN.join(', ')}`);
  }
  const parts = splitFrontmatter(t.text);
  const doc = parts.doc;
  const { fields } = extensionFields(store, opts.fields, true);
  for (const [key, value] of fields) doc.set(key, value);
  if (status !== undefined) doc.set('status', status);
  if (opts.assignee !== undefined) doc.set('assignee', opts.assignee);
  if (opts.pr) {
    const prs = asList(doc.toJS().prs);
    if (!prs.includes(opts.pr)) prs.push(opts.pr);
    const node = doc.createNode(prs);
    node.flow = true;
    doc.set('prs', node);
  }
  if (CLOSED.includes(status) || opts.touch) doc.set('updated', today());
  const what = opts.note ?? (status === undefined ? null : status === 'done' ? 'done' : `${status}${opts.assignee ? ` (${opts.assignee})` : ''}`);
  const line = what === null ? null : `_${today()}: ${what.replace(/\.$/, '')}${opts.pr ? `, ${opts.pr}` : ''}._`;
  const yaml = doc.toString({ lineWidth: 0, flowCollectionPadding: false });
  const text = `---\n${yaml}---\n${line === null ? parts.body : appendStatus(parts.body, line)}`;
  writeChecked(root, t.path, text);
  return { id, file: t.file, status: status ?? t.meta.status };
}

// ---------------------------------------------------------------------------------------------
// Edit a filed ticket's own keys ([DIB-34](../tickets/DIB-34.md)).

/** The keys `dibber edit` writes, each with its own options. */
export const EDITABLE = ['title', 'description', 'depends_on', 'parent', 'order', 'type', 'tags', 'project', 'repos', 'not_before'];

const isEmpty = (v) => v === undefined || v === null;
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// A value for the dated status line: a code span, safe in MDX and wide enough for any backtick in it.
function shown(v) {
  if (isEmpty(v)) return 'none';
  const text = typeof v === 'object' ? flowText(v) : String(v);
  const ticks = '`'.repeat(Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${ticks}${pad}${text}${pad}${ticks}`;
}

// A list or a map as one line of YAML: `[a, b]`, `{src/cli: true}`.
function flowText(v) {
  const doc = new Document(v);
  visit(doc, { Collection(_, node) { node.flow = true; } });
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false }).trim();
}

/** The ticket ids `id`'s new `deps` would lead back to `id` through, or null: R-DIB-8's no-cycle rule. */
function cycleThrough(store, id, deps) {
  const edges = new Map(store.tickets.map((t) => [t.meta.id, asList(t.meta.depends_on)]));
  edges.set(id, deps);
  const seen = new Set();
  const walk = (at, path) => {
    for (const next of edges.get(at) ?? []) {
      if (next === id) return [...path, next];
      if (seen.has(next) || !edges.has(next)) continue;
      seen.add(next);
      const found = walk(next, [...path, next]);
      if (found) return found;
    }
    return null;
  };
  return walk(id, [id]);
}

// One entry of a **Depends on:** line: an id, bare, in a code span or as a link, with an optional
// parenthesised annotation (`FLDH-12 (the registry)`).
function parseDependsLine(text) {
  const entries = [];
  let rest = text.trim();
  if (!rest.endsWith('.')) return null;
  rest = rest.slice(0, -1);
  if (rest.trim() === 'none') return [];
  const idPart = /^(?:\[`?([^\]`]+)`?\]\([^)\s]*\)|`([^`]+)`|([^\s,()`[\]]+))/;
  while (rest.length) {
    const m = idPart.exec(rest);
    if (!m) return null;
    const id = m[1] ?? m[2] ?? m[3];
    if (!ID_RE.test(id) && !QUALIFIED_RE.test(id)) return null;
    let i = m[0].length;
    if (rest.slice(i).startsWith(' (')) {
      let depth = 0;
      let j = i + 1;
      for (; j < rest.length; j++) {
        if (rest[j] === '(') depth++;
        else if (rest[j] === ')' && --depth === 0) break;
      }
      if (depth !== 0) return null;
      i = j + 1;
    }
    entries.push({ id, text: rest.slice(0, i) });
    rest = rest.slice(i);
    if (!rest.length) break;
    if (!rest.startsWith(', ')) return null;
    rest = rest.slice(2);
  }
  return entries;
}

/**
 * Rewrite the body's `**Depends on:**` line to name `deps` (R-DIB-11), keeping the way each id
 * that stays was written: a link, a code span, an annotation. The line's paragraph is read as a
 * list of entries; one that does not read as `before`'s ids, such as prose joining them with
 * "and", is left as it is and reported. A body with no such line gets none.
 */
function rewriteDependsLine(body, before, deps) {
  const lines = body.split('\n');
  const at = lines.findIndex((l) => /^\*\*Depends on:\*\*/.test(l));
  if (at < 0) return { body, note: null };
  let end = at + 1; // the paragraph: following lines up to a blank one or the next header line
  while (end < lines.length && lines[end].trim() !== '' && !/^\*\*[^*]+:\*\*/.test(lines[end]) && !/^#/.test(lines[end])) end++;
  const cr = lines[end - 1].endsWith('\r') ? '\r' : '';
  const text = lines.slice(at, end).map((l) => l.replace(/\r$/, '')).join(' ').replace(/^\*\*Depends on:\*\*\s*/, '');
  const entries = parseDependsLine(text);
  if (!entries || !same([...entries.map((e) => e.id)].sort(), [...before].sort())) {
    return { body, note: `the **Depends on:** line does not read as a list of the old dependencies, so it was left as it was: make it name ${deps.length ? deps.join(', ') : 'none'}` };
  }
  const written = new Map(entries.map((e) => [e.id, e.text]));
  const line = `**Depends on:** ${deps.length ? `${deps.map((d) => written.get(d) ?? d).join(', ')}.` : 'none.'}${cr}`;
  lines.splice(at, end - at, line);
  return { body: lines.join('\n'), note: null };
}

// Put a key the ticket did not have where the store's key order puts it, after the nearest key
// before it that the ticket has, instead of at the end.
function placeNewKey(doc, key, order) {
  const items = doc.contents?.items;
  if (!Array.isArray(items)) return;
  const index = items.findIndex((p) => p.key?.value === key || p.key === key);
  const want = order.indexOf(key);
  if (index < 0 || want < 0) return;
  const [pair] = items.splice(index, 1);
  let after = -1;
  for (let i = 0; i < items.length; i++) {
    const k = items[i].key?.value ?? items[i].key;
    const o = order.indexOf(k);
    if (o >= 0 && o < want) after = i;
  }
  items.splice(after + 1, 0, pair);
}

/**
 * Change a filed ticket's own keys, in place ([DIB-34](../tickets/DIB-34.md)): its title,
 * description, dependencies, parent, order, type, tags, project, repos and not_before, plus any
 * key the store's schema declares (`fields`). Never `id` or `status`: those are `set`'s, `claim`'s
 * and `done`'s, and with a coordinator the progress is its record (R-DIB-6), so editing a
 * coordinated ticket's keys is allowed and its status is left alone. The ticket's `updated` moves
 * to today, where its schema allows the key, and a dated line under `## Status` names what
 * changed. A refusal changes nothing.
 *
 * `opts`: `title`, `description` (`null` removes it), `dependsOn` (the whole list),
 * `addDependencies`, `removeDependencies`, `parent` (`null` removes it), `order` (`null`
 * removes it), `type` (`null` removes it), `tags` (the whole list), `addTags`, `removeTags`,
 * `project` (`null` removes it), `repos` (the whole list), `notBefore` (`null` removes it),
 * `fields` (`KEY=VALUE` entries), `note`.
 */
export function editTicket(root, id, opts = {}) {
  const store = readStore(root);
  if (!store.exists) throw new Refusal(`there is no store at \`${store.storeRel}/\`; run \`dibber init\` first`);
  const t = findTicket(store, id);
  const meta = t.meta;
  const next = new Map(); // key → new value (undefined: remove the key)
  const local = (d) => ID_RE.test(d) && !QUALIFIED_RE.test(d);

  if (opts.title !== undefined) {
    const given = String(opts.title).trim();
    if (!given) throw new Refusal('a ticket needs a title');
    const prefix = new RegExp(`^${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+[—–-]\\s+`);
    const keepPrefix = prefix.test(String(meta.title ?? '')) && !prefix.test(given);
    next.set('title', keepPrefix ? `${id} — ${given}` : given);
  }
  if (opts.description !== undefined) next.set('description', opts.description === null ? undefined : String(opts.description));

  const listOpts = opts.dependsOn !== undefined || opts.addDependencies?.length || opts.removeDependencies?.length;
  if (listOpts) {
    if (opts.dependsOn !== undefined && (opts.addDependencies?.length || opts.removeDependencies?.length)) {
      throw new Refusal('give the whole list with --depends-on, or change it with --add-dependency and --remove-dependency, not both');
    }
    let deps = opts.dependsOn !== undefined ? asList(opts.dependsOn) : asList(meta.depends_on);
    for (const d of asList(opts.removeDependencies)) {
      if (!deps.includes(d)) throw new Refusal(`\`${id}\` does not depend on \`${d}\``);
      deps = deps.filter((x) => x !== d);
    }
    for (const d of asList(opts.addDependencies)) if (!deps.includes(d)) deps.push(d);
    deps = [...new Set(deps)];
    for (const d of deps) {
      if (!ID_RE.test(d) && !QUALIFIED_RE.test(d)) throw new Refusal(`\`${d}\` is not a ticket id`);
      if (d === id) throw new Refusal(`\`${id}\` cannot depend on itself`);
      if (local(d) && !store.tickets.some((x) => x.meta.id === d)) throw new Refusal(`\`depends_on\` names \`${d}\`, which is not a ticket in this store`);
    }
    const cycle = cycleThrough(store, id, deps);
    if (cycle) throw new Refusal(`dependencies would form a cycle: ${cycle.join(' → ')} (R-DIB-8)`);
    next.set('depends_on', deps);
  }

  if (opts.parent !== undefined) {
    if (opts.parent !== null) {
      if (!ID_RE.test(opts.parent)) throw new Refusal(`\`parent\` must be a ticket id in this store, not \`${opts.parent}\``);
      if (opts.parent === id) throw new Refusal(`\`${id}\` cannot be its own parent`);
      if (!store.tickets.some((x) => x.meta.id === opts.parent)) throw new Refusal(`\`parent\` names \`${opts.parent}\`, which is not a ticket in this store`);
      const parents = new Map(store.tickets.map((x) => [x.meta.id, x.meta.parent]));
      for (let at = opts.parent, n = 0; at !== undefined && n <= parents.size; at = parents.get(at), n++) {
        if (at === id) throw new Refusal(`\`${opts.parent}\` is already a child of \`${id}\`: the parents would form a loop`);
      }
    }
    next.set('parent', opts.parent ?? undefined);
  }
  if (opts.order !== undefined) {
    if (opts.order === null) next.set('order', undefined);
    else {
      const n = Number(opts.order);
      if (String(opts.order).trim() === '' || !Number.isFinite(n)) throw new Refusal(`\`order\` must be a number, not \`${opts.order}\``);
      next.set('order', n);
    }
  }
  if (opts.type !== undefined) next.set('type', opts.type ?? undefined);
  if (opts.tags !== undefined || opts.addTags?.length || opts.removeTags?.length) {
    if (opts.tags !== undefined && (opts.addTags?.length || opts.removeTags?.length)) {
      throw new Refusal('give the whole list with --tags, or change it with --add-tag and --remove-tag, not both');
    }
    let tags = opts.tags !== undefined ? asList(opts.tags) : asList(meta.tags);
    tags = tags.filter((x) => !asList(opts.removeTags).includes(x));
    for (const x of asList(opts.addTags)) if (!tags.includes(x)) tags.push(x);
    next.set('tags', [...new Set(tags)]);
  }
  if (opts.project !== undefined) next.set('project', opts.project === null || opts.project === '' ? undefined : String(opts.project));
  if (opts.repos !== undefined) next.set('repos', [...new Set(asList(opts.repos))]);
  if (opts.notBefore !== undefined) next.set('not_before', opts.notBefore ?? undefined);

  const { fields, keys } = extensionFields(store, opts.fields, true);
  for (const [key, value] of fields) next.set(key, value);
  for (const key of unsetKeys(store, opts.unset)) {
    if (fields.has(key)) throw new Refusal(`give --field ${key}=… or --unset ${key}, not both`);
    next.set(key, undefined);
  }

  if (!next.size) throw new Refusal(`nothing to change: dibber edit ${id} --title|--description|--depends-on|--add-dependency|--remove-dependency|--parent|--order|--type|--tags|--add-tag|--remove-tag|--project|--repos|--not-before|--field KEY=VALUE|--unset KEY`);

  const changed = [];
  for (const [key, value] of next) {
    const from = meta[key];
    if (isEmpty(from) && value === undefined) continue;
    if (same(from, value)) continue;
    changed.push({ key, from: from ?? null, to: value ?? null });
  }
  if (!changed.length) return { id, file: t.file, status: meta.status, changed, notes: [] };

  const parts = splitFrontmatter(t.text);
  const doc = parts.doc;
  const order = orderFields(Object.fromEntries([...Object.keys(TICKET_SCHEMA.properties), ...keys].map((k) => [k, true])), keys);
  const keyOrder = Object.keys(order);
  for (const { key, to } of changed) {
    if (to === null) {
      doc.delete(key);
      continue;
    }
    const had = doc.has(key);
    if (to !== null && typeof to === 'object') {
      // Keep a collection in the style the file wrote it: a block list stays a block list. A new
      // list is written flow, as `new` writes one; a new map, block, unless it is empty.
      const node = doc.createNode(to);
      const before = doc.get(key, true);
      const size = Array.isArray(to) ? to.length : Object.keys(to).length;
      const kept = (isSeq(before) || isMap(before)) && before.items.length && size ? Boolean(before.flow) : null;
      node.flow = kept ?? (Array.isArray(to) || size === 0);
      doc.set(key, node);
    } else doc.set(key, to);
    if (!had) placeNewKey(doc, key, keyOrder);
  }
  if (schemaAllowsKey(storeSchema(store), 'updated')) {
    const had = doc.has('updated');
    doc.set('updated', today());
    if (!had) placeNewKey(doc, 'updated', keyOrder);
  }

  const notes = [];
  let body = parts.body;
  const deps = changed.find((c) => c.key === 'depends_on');
  if (deps) {
    const r = rewriteDependsLine(body, asList(deps.from), asList(deps.to));
    body = r.body;
    if (r.note) notes.push(r.note);
  }
  const project = changed.find((c) => c.key === 'project' && c.to !== null);
  if (project && !store.pages.some((p) => p.meta.page === 'project' && String(p.meta.id) === project.to)) {
    notes.push(`no page in the store has \`page: project\` and the id \`${project.to}\` (R-DIB-10): add one, e.g. ${store.storeRel}/projects/${project.to}.md`);
  }
  const what = changed.map(({ key, from, to }) => (key === 'description' ? `\`description\` ${from === null ? 'added' : to === null ? 'removed' : 'rewritten'}` : `\`${key}\` ${shown(from)} → ${shown(to)}`));
  const reason = opts.note ? `: ${String(opts.note).replace(/\.$/, '')}` : '';
  const line = `_${today()}: edited ${what.join('; ')}${reason}._`;
  const yaml = doc.toString({ lineWidth: 0, flowCollectionPadding: false });
  writeChecked(root, t.path, `---\n${yaml}---\n${appendStatus(body, line)}`);
  return { id, file: t.file, status: meta.status, changed, notes };
}

/** Of `ids`, or of the whole store, the coordinated tickets' ids. */
function coordinatedIds(store, ids = null) {
  return store.tickets
    .filter((t) => t.meta.status === COORDINATED && ID_RE.test(String(t.meta.id)) && (ids === null || ids.includes(t.meta.id)))
    .map((t) => t.meta.id);
}

/** Claim: available → in-progress, with an advisory assignee. Refuses a ticket that is not ready.
 *  A store whose item.schema.json does not allow `assignee` gets the claim without it: the note
 *  under `## Status` still names who claimed it ([DIB-42](../tickets/DIB-42.md)). */
export function claim(root, id, opts = {}) {
  const store = readStore(root);
  const t = findTicket(store, id);
  if (t.meta.status === COORDINATED) throw new Refusal(`\`${id}\` is coordinated; claim it through the coordinator`);
  const { ready, waits } = readiness(store, t, coordinatorStates(root, store, coordinatedIds(store, asList(t.meta.depends_on))).states);
  if (!ready && !opts.force) {
    if (t.meta.status !== 'available') throw new Refusal(`\`${id}\` is \`${t.meta.status}\`, not available`);
    throw new Refusal(`\`${id}\` waits on ${waits.map((w) => `${w.id} (${w.why})`).join(', ')}; pass --force to claim it anyway`);
  }
  const who = opts.as || git(root, 'config', 'user.name') || process.env.USER || 'me';
  const allowed = schemaAllowsKey(storeSchema(store), 'assignee');
  const r = setStatus(root, id, 'in-progress', { ...(allowed && { assignee: who }), note: `claimed by ${who}` });
  return { ...r, assignee: allowed ? who : null };
}

/** The overview: every ticket with its readiness, in reading order. */
export function listTickets(root, filter = {}) {
  const store = readStore(root);
  const { states, error } = filter.offline ? { states: new Map(), error: null } : coordinatorStates(root, store, coordinatedIds(store));
  if (error) filter.onError?.(error);
  const closedNow = (t) => t.closed || (t.meta.status === COORDINATED && states.get(t.meta.id)?.closed === true);
  const rows = store.tickets
    .filter((t) => (filter.closed ? true : !closedNow(t)))
    .sort(byOrderThenId)
    .map((t) => {
      const { ready, waits } = readiness(store, t, states);
      return {
        id: t.meta.id,
        title: String(t.meta.title ?? ''),
        status: t.meta.status,
        ready,
        waits,
        assignee: t.meta.assignee ?? null,
        parent: t.meta.parent ?? null,
        project: t.meta.project ?? null,
        tags: asList(t.meta.tags),
        order: t.meta.order ?? null,
        file: t.file,
        closed: closedNow(t),
        ...(t.meta.status === COORDINATED && { coordinator: states.get(t.meta.id) ?? null }),
      };
    });
  return rows.filter((r) => (!filter.ready || r.ready) && (!filter.status || r.status === filter.status));
}

export { LIVE, CLOSED, STATUSES };
