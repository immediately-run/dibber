// tickets.mjs — write tickets: file a new one, change its status, close it.
// Tickets: [DIB-7](../tickets/DIB-7.md), [DIB-2](../tickets/DIB-2.md), [DIB-24](../tickets/DIB-24.md).
// Every write changes one ticket's own file in place (R-DIB-2, R-DIB-7). Nothing here touches
// git's index: the person or agent doing the work stages and commits the ticket with the work,
// like any other file they changed.

import { randomInt } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { Document, parseDocument, visit } from 'yaml';
import { readStore, splitFrontmatter, rel, LIVE, CLOSED, CLOSED_WITHDRAWN, COORDINATED, STATUSES, hasCoordinator, takesAnyPrefix, ID_RE, QUALIFIED_RE, idNumber, asList, byOrderThenId } from './store.mjs';
import { checkStore, TICKET_SCHEMA, schemaAllowsKey } from './check.mjs';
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

function coordinatorId(root, store, coordinator) {
  const argv = coordinator?.next;
  if (!Array.isArray(argv) || !argv[0] || !argv.every((arg) => typeof arg === 'string')) {
    throw new Refusal('coordinator.next must be an executable and its arguments');
  }
  // The prefix only when it is needed: a coordinator that prints whole ids needs none (DIB-41).
  const prefixOf = () => storePrefix(store);
  const [command, ...args] = argv.map((arg) => (arg.includes('<prefix>') ? arg.replaceAll('<prefix>', prefixOf()) : arg));
  let output;
  try {
    output = execFileSync(command, args, {
      cwd: root, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    throw new Refusal(`the coordinator failed to allocate a ticket id: it ${describeFailure(err)}; pass --offline to use local allocation`);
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
    if (key === 'id' || key === 'status' || key === 'page' || (readerOnly && builtIn)) {
      throw new Refusal(`--field cannot write Dibber-owned key \`${key}\``);
    }
    if (!builtIn && !Object.hasOwn(schema?.properties ?? {}, key)
        && !Object.keys(schema?.patternProperties ?? {}).some((pattern) => new RegExp(pattern).test(key))) {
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
    fields.set(key, value);
  }
  return { fields, keys: Object.keys(schema?.properties ?? {}) };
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
export function allocateTicketId(root, store, { id, offline } = {}) {
  if (id !== undefined) return reservedId(root, store, id);
  const coordinator = store.settings.raw?.coordinator;
  return coordinator !== undefined && !offline
    ? coordinatorId(root, store, coordinator)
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
  return { id, file: rel(root, path), ...(offline && { offline: true }) };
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
