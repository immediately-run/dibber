// check.mjs — judge a store against the Dibber spec (SPEC_VERSION): every rule that can be checked from the files.
// Tickets: [DIB-6](../tickets/DIB-6.md), [DIB-5](../tickets/DIB-5.md), [DIB-24](../tickets/DIB-24.md).
// Each problem names the rule it breaks (R-DIB-n), the file, and what to do, in plain words.
//
// Errors break a rule. Warnings are conventions (R-DIB-10, R-DIB-11) a store may not follow
// yet; they never fail a check.

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import { SKILL_HOMES, skillInstallProblem } from './init.mjs';
import { SPEC_VERSION, readStore, rel, CLOSED, STATUSES, COORDINATED, hasCoordinator, takesAnyPrefix, ID_RE, QUALIFIED_RE, asList } from './store.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const legacyPageKind = (meta) =>
  meta.page === undefined && meta.status === undefined && typeof meta.kind === 'string' &&
  meta.kind !== '' && meta.kind !== 'ticket' ? meta.kind : undefined;

export const TICKET_SCHEMA = JSON.parse(readFileSync(join(HERE, '..', 'ticket.schema.json'), 'utf8'));
const CONFIG_SCHEMA = JSON.parse(readFileSync(join(HERE, '..', 'config.schema.json'), 'utf8'));

export { SPEC_VERSION };
const parseVersion = (v) => v.split('.').map(Number);

const ajv = new Ajv({ allErrors: true, strict: false });
const validateTicket = ajv.compile(TICKET_SCHEMA);
const validateConfig = ajv.compile(CONFIG_SCHEMA);

function describeSchemaError(e) {
  const key = e.instancePath.replace(/^\//, '').replace(/\//g, '.') || null;
  // A key the schema does not allow: Ajv names it in `propertyName` (a `propertyNames` subschema
  // failing) or in `params.additionalProperty`, never in `instancePath` ([DIB-42](../tickets/DIB-42.md)).
  const unwanted = e.propertyName ?? (e.keyword === 'additionalProperties' ? e.params.additionalProperty : undefined);
  if (unwanted !== undefined) {
    const at = key ? ` in \`${key}\`` : '';
    if (e.keyword === 'enum') return `the key \`${unwanted}\`${at} is not one the schema allows (it allows: ${e.params.allowedValues.join(', ')})`;
    if (e.keyword === 'additionalProperties') return `the key \`${unwanted}\`${at} is not one the schema allows`;
    return `the key \`${unwanted}\`${at} is not one the schema allows: it ${e.message}`;
  }
  if (e.keyword === 'required') return `the required key \`${e.params.missingProperty}\` is missing`;
  if (e.keyword === 'enum') return `\`${key}\` must be one of: ${e.params.allowedValues.join(', ')}`;
  return key ? `\`${key}\` ${e.message}` : e.message;
}

/** Ajv's errors as one line each. A failing `propertyNames` comes as two errors, the subschema's
 *  (which names the key) and its own; the second says nothing more, so it is left out. */
function describeSchemaErrors(errors) {
  const named = new Set(errors.filter((e) => e.propertyName !== undefined).map((e) => `${e.instancePath}\0${e.propertyName}`));
  return errors
    .filter((e) => !(e.keyword === 'propertyNames' && named.has(`${e.instancePath}\0${e.params.propertyName}`)))
    .map(describeSchemaError);
}

/** Whether a ticket in a store with this item schema may carry `key` at its top level: the
 *  schema's `propertyNames` accepts it, and an `additionalProperties: false` lists it in
 *  `properties` or matches it in `patternProperties` ([DIB-42](../tickets/DIB-42.md)). Only those
 *  two keywords are read; a schema that forbids a key some other way is left to the check. */
export function schemaAllowsKey(schema, key) {
  if (!schema || typeof schema !== 'object') return true;
  const anyValue = (o) => Object.fromEntries(Object.keys(o && typeof o === 'object' ? o : {}).map((k) => [k, true]));
  const probe = { propertyNames: schema.propertyNames ?? true };
  if (schema.additionalProperties === false) {
    Object.assign(probe, { properties: anyValue(schema.properties), patternProperties: anyValue(schema.patternProperties), additionalProperties: false });
  }
  try {
    return ajv.validate(probe, { [key]: null });
  } catch {
    return true;
  }
}

// The parts of a store schema that say which top-level keys a ticket has: the schema itself and
// what it pulls in through `allOf` and local `$ref`s (`#/definitions/…`, `#/$defs/…`).
function schemaParts(schema, root = schema, seen = new Set()) {
  if (!schema || typeof schema !== 'object' || seen.has(schema)) return [];
  seen.add(schema);
  const parts = [schema];
  if (typeof schema.$ref === 'string' && schema.$ref.startsWith('#/')) {
    const target = schema.$ref.slice(2).split('/').reduce((at, k) => at?.[k.replace(/~1/g, '/').replace(/~0/g, '~')], root);
    parts.push(...schemaParts(target, root, seen));
  }
  for (const sub of Array.isArray(schema.allOf) ? schema.allOf : []) parts.push(...schemaParts(sub, root, seen));
  return parts;
}

// A probe no store would name: a `propertyNames` that turns it away lists the keys it allows.
const PROBE_KEY = '\u0000dibber-undeclared-key';
const namesAccept = (names, key) => {
  try {
    return ajv.validate({ propertyNames: names }, { [key]: null });
  } catch {
    return false;
  }
};

/**
 * Whether a store schema declares `key` as a ticket key of its own, so `--field` may write it
 * ([DIB-33](../tickets/DIB-33.md)): `properties` names it, a `patternProperties` pattern matches
 * it, or a `propertyNames` that lists the allowed keys (an `enum`, a `const`, a `pattern`)
 * accepts it — Baton's and Fieldhouse's schemas name most of their keys that way. Read through
 * `allOf` and local `$ref`s.
 */
export function schemaDeclaresKey(schema, key) {
  for (const part of schemaParts(schema)) {
    if (part.properties && typeof part.properties === 'object' && Object.hasOwn(part.properties, key)) return true;
    if (Object.keys(part.patternProperties ?? {}).some((pattern) => { try { return new RegExp(pattern, 'u').test(key); } catch { return false; } })) return true;
    if (part.propertyNames !== undefined && part.propertyNames !== true && !namesAccept(part.propertyNames, PROBE_KEY) && namesAccept(part.propertyNames, key)) return true;
  }
  return false;
}

/** The subschema a store schema gives `key`'s value, or null: from `properties`, else the first
 *  matching `patternProperties`, with a local `$ref` followed. */
export function schemaForKey(schema, key) {
  for (const part of schemaParts(schema)) {
    let sub = part.properties && typeof part.properties === 'object' && Object.hasOwn(part.properties, key) ? part.properties[key] : undefined;
    if (sub === undefined) {
      const pattern = Object.keys(part.patternProperties ?? {}).find((p) => { try { return new RegExp(p, 'u').test(key); } catch { return false; } });
      if (pattern !== undefined) sub = part.patternProperties[pattern];
    }
    if (sub && typeof sub === 'object') {
      const merged = Object.assign({}, ...schemaParts(sub, schema).reverse());
      delete merged.$ref;
      return merged;
    }
  }
  return null;
}

/** The order a store schema gives its keys ([DIB-40](../tickets/DIB-40.md)): a `propertyNames`
 *  enum's, which lists every key a ticket may carry, then `properties`' keys it leaves out. */
export function schemaKeyOrder(schema) {
  const keys = [];
  for (const part of schemaParts(schema)) {
    if (Array.isArray(part.propertyNames?.enum)) keys.push(...part.propertyNames.enum.filter((k) => typeof k === 'string'));
  }
  for (const part of schemaParts(schema)) keys.push(...Object.keys(part.properties && typeof part.properties === 'object' ? part.properties : {}));
  return [...new Set(keys)];
}

/**
 * Check the store in the repository at `root`.
 * @returns {{ store, errors: Problem[], warnings: Problem[] }} where Problem is
 *   `{ rule, file, message }`.
 */
export function checkStore(root) {
  const errors = [];
  const warnings = [];
  const err = (rule, file, message) => errors.push({ rule, file, message });
  const warn = (rule, file, message) => warnings.push({ rule, file, message });

  const store = readStore(root);
  const { settings } = store;

  // R-DIB-14: the settings file.
  if (settings.path) {
    const file = rel(root, settings.path);
    if (settings.error) err('R-DIB-14', file, settings.error);
    else if (!validateConfig(settings.raw)) {
      for (const m of describeSchemaErrors(validateConfig.errors)) err('R-DIB-14', file, m);
    } else if (settings.raw.spec !== undefined) {
      // R-DIB-15: the store is held to the version it names.
      const [major, minor] = parseVersion(settings.raw.spec);
      const [ownMajor, ownMinor] = parseVersion(SPEC_VERSION);
      if (major < ownMajor) {
        err('R-DIB-15', file, `the store follows Dibber spec ${settings.raw.spec}, a major version behind ${SPEC_VERSION}: run \`dibber migrate\` to move it`);
      } else if (major > ownMajor || (major === ownMajor && minor > ownMinor)) {
        warn('R-DIB-15', file, `the store follows Dibber spec ${settings.raw.spec}, newer than the ${SPEC_VERSION} this dibber knows: update dibber`);
      }
    }
  }
  if (!store.exists) {
    err('R-DIB-14', settings.path ? rel(root, settings.path) : settings.store, `the store folder \`${settings.store}/\` does not exist`);
    return { store, errors, warnings };
  }

  // R-DIB-3: the store's own schema, if it carries one.
  let validateItem = null;
  const itemSchemaPath = join(store.storeDir, 'item.schema.json');
  if (existsSync(itemSchemaPath)) {
    try {
      validateItem = ajv.compile(JSON.parse(readFileSync(itemSchemaPath, 'utf8')));
    } catch (e) {
      err('R-DIB-3', rel(root, itemSchemaPath), `the store's item.schema.json does not load: ${e.message}`);
    }
  }

  for (const page of store.pages) {
    if (legacyPageKind(page.meta)) {
      warn('R-DIB-1', page.file, 'legacy kind page marker; run dibber migrate');
    } else if (page.meta.id !== undefined && page.meta.page === undefined && page.meta.status === undefined) {
      err('R-DIB-5', page.file, 'an entry with an id needs status for a ticket or page for a page');
    }
  }

  for (const b of store.broken) err('R-DIB-5', b.file, `the frontmatter is not valid YAML (${b.error})`);

  // Per ticket.
  // A coordinator allocates ids, so its store takes them as it gives them, whatever their prefix
  // ([DIB-41](../tickets/DIB-41.md)).
  const prefixOK = settings.prefix && !settings.error && validateConfig(settings.raw ?? {}) && !takesAnyPrefix(settings);
  for (const t of store.tickets) {
    const { meta, file } = t;
    const id = meta.id;
    if (typeof id !== 'string' || !ID_RE.test(id)) {
      err('R-DIB-4', file, `the id \`${id}\` must have a letter-led alphanumeric prefix, a dash, and a decimal or lowercase base-36 suffix`);
      continue;
    }
    if (t.name !== id) err('R-DIB-1', file, `the file is named \`${t.name}${t.ext}\` but its id is \`${id}\`; name it \`${id}${t.ext}\``);
    if (prefixOK && id.split('-')[0] !== settings.prefix) {
      err('R-DIB-14', file, `the id \`${id}\` does not use the prefix \`${settings.prefix}\` that .dibber/config.json names`);
    }
    if (!validateTicket(meta)) {
      for (const e of validateTicket.errors) {
        const rule = e.instancePath === '/status' ? 'R-DIB-6' : 'R-DIB-5';
        err(rule, file, describeSchemaError(e));
      }
    }
    if (meta.status === COORDINATED && !hasCoordinator(settings)) {
      err('R-DIB-6', file, `\`status: ${COORDINATED}\` needs a \`coordinator\` in .dibber/config.json`);
    }
    if (validateItem && !validateItem(meta)) {
      for (const m of describeSchemaErrors(validateItem.errors)) err('R-DIB-3', file, `the store's item.schema.json: ${m}`);
    }
  }

  // Store-wide: ids unique (R-DIB-4), relations resolve and form no cycle (R-DIB-8).
  const byId = new Map();
  for (const t of store.tickets) {
    const id = t.meta.id;
    if (typeof id !== 'string') continue;
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, t);
      continue;
    }
    err('R-DIB-4', t.file, `the id \`${id}\` is already taken by ${prev.file}; an id is never reused`);
  }

  for (const t of store.tickets) {
    const deps = asList(t.meta.depends_on);
    for (const d of deps) {
      if (QUALIFIED_RE.test(d)) continue; // another repository's ticket: the reader's configuration resolves it
      if (!byId.has(d)) err('R-DIB-8', t.file, `\`depends_on\` names \`${d}\`, which is not a ticket in this store`);
    }
    const parent = t.meta.parent;
    if (typeof parent === 'string' && ID_RE.test(parent) && !byId.has(parent)) {
      err('R-DIB-8', t.file, `\`parent\` names \`${parent}\`, which is not a ticket in this store`);
    }
  }

  // Cycles over local depends_on edges; reported once, on the cycle's first file in path order.
  const state = new Map();
  const reported = new Set();
  const visit = (id, stack) => {
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'open') {
      const cycle = stack.slice(stack.indexOf(id));
      const key = [...cycle].sort().join(',');
      if (!reported.has(key)) {
        reported.add(key);
        const files = cycle.map((c) => byId.get(c)).filter(Boolean).sort((a, b) => a.file.localeCompare(b.file));
        err('R-DIB-8', files[0].file, `dependencies form a cycle: ${[...cycle, id].join(' → ')}`);
      }
      return;
    }
    state.set(id, 'open');
    for (const d of asList(byId.get(id)?.meta.depends_on)) if (byId.has(d)) visit(d, [...stack, id]);
    state.set(id, 'done');
  };
  for (const id of [...byId.keys()].sort()) visit(id, []);

  // Conventions: warnings only.
  const projects = new Set(store.pages.filter((p) => (p.meta.page ?? legacyPageKind(p.meta)) === 'project').map((p) => String(p.meta.id)));
  for (const t of store.tickets) {
    const project = t.meta.project;
    if (typeof project === 'string' && !projects.has(project)) {
      warn('R-DIB-10', t.file, `\`project\` names \`${project}\`, but no page in the store has \`page: project\` and that id`);
    }
    const m = /^\*\*Depends on:\*\*\s*(.*)$/m.exec(t.body);
    if (m) {
      const deps = asList(t.meta.depends_on);
      const want = deps.length ? `${deps.join(', ')}.` : 'none.';
      const got = m[1].trim();
      const plainIds = got.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/`/g, '');
      if (plainIds !== want) warn('R-DIB-11', t.file, `the **Depends on:** line says "${got}" but depends_on is ${deps.length ? `[${deps.join(', ')}]` : 'empty'}`);
    }
  }

  // The repository's installed Dibber skills (not the format): a broken one means an agent
  // harness silently loses it, so say so and how to fix it.
  for (const home of SKILL_HOMES) {
    let names = [];
    try { names = readdirSync(join(root, home)); } catch {}
    for (const name of names.filter((n) => n.startsWith('dibber-')).sort()) {
      const problem = skillInstallProblem(join(root, home, name));
      if (problem) warn('setup', `${home}/${name}`, `the agent skill ${problem}, so agents will not find it; run \`dibber init --yes --update-skills\` to write it again as a copy`);
    }
  }

  return { store, errors, warnings };
}

export { STATUSES, CLOSED };
