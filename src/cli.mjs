// cli.mjs — the `dibber` command ([DIB-7](../tickets/DIB-7.md)). Optional: the format needs no tool (SPEC.md), and every
// command here does what a person could do by editing files. `--json` on every command, for
// agents.

import { createInterface } from 'node:readline/promises';
import { resolve } from 'node:path';
import { checkStore } from './check.mjs';
import { Refusal, newTicket, setStatus, claim, listTickets, editTicket, STATUSES } from './tickets.mjs';
import { init, defaultPrefix } from './init.mjs';
import { importTickets } from './import.mjs';
import { migrateStore } from './migrate.mjs';
import { intakeGitHub } from './intake.mjs';

const HELP = `dibber — Git as your issue tracker: an open format built on Markdown (https://github.com/immediately-run/dibber)

Usage: dibber <command> [options]        (every command takes --json and --root <dir>)

  init [--prefix P] [--ids numeric|random] [--store DIR] [--yes] [--no-agents] [--update-skills] [--link-skills]
      [--no-immediately-run]       set this repository up: .dibber/config.json, the store,
                                   a first ticket, AGENTS.md, the agent skills, and the files
                                   that open the store as a board on immediately.run;
                                   --link-skills links .claude/skills/ to .agents/skills/
                                   instead of copying; --no-immediately-run leaves the board
                                   files out
  check [--strict]                 check the store against the Dibber spec; --strict fails
                                   on warnings too
  list [--ready] [--status S] [--all] [--offline]
                                   the overview: what is ready, in progress and waiting;
                                   --offline does not ask the coordinator
  new --title "…" [--why "…"] [--what "…"] [--criterion "…"]… [--depends-on ID,…]
      [--id ID | --offline | --external] [--body-file PATH] [--field KEY=VALUE]…
                                   --external reserves work outside the factory through the coordinator
      [--parent ID] [--tags a,b] [--project P] [--order N] [--brief "…"] [--mdx]
      [--status S]
                                   file a ticket with the next free id; its status is
                                   orchestrator with a coordinator, else available
  migrate [--to-orchestrator]      update legacy page markers and custom types in place;
                                   --to-orchestrator hands a coordinated store's live
                                   tickets to the coordinator
  intake github <issue.json>       file a quoted GitHub issue report
  import github|linear|jira <export> [--source-url URL]
                                   import tickets from a local export
  claim <id> [--as NAME] [--force] available → in-progress, with you as assignee (where the store allows one)
  set <id> [<status>] [--field KEY=VALUE]… [--pr URL] [--note "…"]
                                   change a status; the file stays where it is
  done <id> [--pr URL] [--note "…"]
                                   close a ticket as done; the file stays where it is
  edit <id> [--title "…"] [--description "…" | --no-description]
      [--depends-on ID,… | --add-dependency ID… --remove-dependency ID…]
      [--parent ID | --no-parent] [--order N | --no-order] [--type T | --no-type]
      [--tags a,b | --add-tag T… --remove-tag T…] [--project P | --no-project]
      [--repos a,b] [--not-before DATE | --no-not-before] [--field KEY=VALUE]… [--unset KEY]…
      [--note "…"]                 change a filed ticket's keys, in place (--field and --unset:
                                   the store schema's own keys): the **Depends on:**
                                   line follows depends_on, updated moves to today and
                                   ## Status says what changed; never its id or status, so a
                                   coordinated ticket stays the coordinator's

Statuses: ${STATUSES.join(', ')}.
Dibber alone fits one person driving a coding agent on their own machine. Several runners,
several people or several LLM providers at once: add a coordinator such as Baton
(https://github.com/immediately-run/baton). Claims here are advisory, not locks.
`;

const FLAGS_WITH_VALUES = new Set(['unset', 'add-dependency', 'remove-dependency', 'add-tag', 'remove-tag', 'type', 'repos', 'not-before', 'source-url', 'id', 'body-file', 'field', 'prefix', 'ids', 'store', 'status', 'title', 'why', 'what', 'criterion', 'depends-on', 'parent', 'tags', 'project', 'order', 'brief', 'as', 'pr', 'note', 'root', 'description', 'assignee']);
const REPEATABLE = new Set(['criterion', 'field', 'unset', 'add-dependency', 'remove-dependency', 'add-tag', 'remove-tag']);

export function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h') { flags.help = true; continue; }
    if (!a.startsWith('--')) { positional.push(a); continue; }
    let [name, value] = a.slice(2).split(/=(.*)/s, 2);
    if (FLAGS_WITH_VALUES.has(name)) {
      if (value === undefined) {
        if (i + 1 >= argv.length) throw new Refusal(`--${name} needs a value`);
        value = argv[++i];
      }
      if (REPEATABLE.has(name)) (flags[name] ??= []).push(value);
      else flags[name] = value;
    } else flags[name] = true;
  }
  return { flags, positional };
}

const csv = (v) => (v ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : []);

function printProblems(out, list, mark) {
  for (const p of list) out.push(`${mark} ${p.file}: ${p.rule} — ${p.message}`);
}

function formatList(rows) {
  if (!rows.length) return 'No tickets. File one: dibber new --title "…"';
  const groups = [
    ['Ready to start', (r) => r.ready],
    ['In progress', (r) => r.status === 'in-progress'],
    ['In review', (r) => r.status === 'in-review'],
    ['Waiting', (r) => r.status === 'available' && !r.ready],
    ['Parked', (r) => r.status === 'deprioritized'],
    ['Coordinated', (r) => r.status === 'orchestrator' && !r.ready && !r.closed],
    ['Closed', (r) => r.closed],
  ];
  const out = [];
  for (const [label, pick] of groups) {
    const g = rows.filter(pick);
    if (!g.length) continue;
    out.push(`${label} (${g.length})`);
    for (const r of g) {
      const extra = [];
      if (r.assignee) extra.push(`@${r.assignee}`);
      if (label === 'Waiting') extra.push(`waits on ${r.waits.map((w) => `${w.id} (${w.why})`).join(', ')}`);
      if (label === 'Coordinated') extra.push(r.coordinator ? [r.coordinator.state, r.coordinator.reason].filter(Boolean).join(': ') : 'coordinated');
      if (label === 'Closed') extra.push(r.coordinator?.state ?? r.status);
      out.push(`  ${r.title}${extra.length ? `  — ${extra.join('; ')}` : ''}`);
    }
    out.push('');
  }
  return out.join('\n').trimEnd();
}

async function ask(question, fallback) {
  if (!process.stdin.isTTY) return fallback;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const a = (await rl.question(`${question} [${fallback}] `)).trim();
    return a || fallback;
  } finally {
    rl.close();
  }
}

/** Run the CLI. Returns `{ code, stdout, stderr }` so tests can drive it in-process. */
export async function run(argv, { cwd = process.cwd(), interactive = true } = {}) {
  const stdout = [];
  const stderr = [];
  let code = 0;
  try {
    const { flags, positional } = parseArgs(argv);
    const [cmd, ...rest] = positional;
    const root = resolve(cwd, flags.root ?? '.');
    const json = (v) => stdout.push(JSON.stringify(v, null, 2));
    if (!cmd || flags.help || cmd === 'help') {
      stdout.push(HELP);
    } else if (cmd === 'check') {
      const { errors, warnings, store } = checkStore(root);
      if (flags.json) json({ ok: errors.length === 0 && !(flags.strict && warnings.length), store: store.storeRel, tickets: store.tickets.length, errors, warnings });
      else {
        printProblems(stdout, errors, '✗');
        printProblems(stdout, warnings, '!');
        const n = `${store.tickets.length} ticket${store.tickets.length === 1 ? '' : 's'}`;
        stdout.push(errors.length ? `${errors.length} problem${errors.length === 1 ? '' : 's'} in ${store.storeRel}/ (${n}).` : `✓ ${store.storeRel}/: ${n}, no problems${warnings.length ? ` (${warnings.length} warning${warnings.length === 1 ? '' : 's'})` : ''}.`);
      }
      code = errors.length || (flags.strict && warnings.length) ? 1 : 0;
    } else if (cmd === 'list') {
      const rows = listTickets(root, { ready: flags.ready, status: flags.status, closed: flags.all, offline: flags.offline, onError: (m) => stderr.push(`dibber: ${m}`) });
      if (flags.json) json(rows);
      else stdout.push(formatList(rows));
    } else if (cmd === 'new') {
      const r = newTicket(root, {
        id: flags.id, offline: flags.offline, external: flags.external, fields: flags.field,
        bodyFile: flags['body-file'] === undefined ? undefined : resolve(cwd, flags['body-file']),
        status: flags.status, title: flags.title, why: flags.why, what: flags.what, criteria: flags.criterion ?? [],
        dependsOn: csv(flags['depends-on']), parent: flags.parent, tags: csv(flags.tags), project: flags.project,
        order: flags.order, brief: flags.brief, description: flags.description, assignee: flags.assignee, mdx: flags.mdx,
      });
      if (flags.json) json(r);
      else stdout.push(`filed ${r.id}: ${r.file}${r.external ? ' (external reservation)' : r.offline ? ' (offline allocation)' : ''}`);
    } else if (cmd === 'migrate') {
      const updated = migrateStore(root, { toOrchestrator: flags['to-orchestrator'] });
      if (flags.json) json({ updated });
      else stdout.push(updated.length ? updated.map((path) => `migrated ${path}`).join('\n') : 'No migration needed.');
    } else if (cmd === 'intake') {
      const [source, file] = rest;
      if (source !== 'github' || !file) throw new Refusal('usage: dibber intake github <issue.json>');
      const r = intakeGitHub(root, resolve(cwd, file));
      if (flags.json) json(r);
      else stdout.push(`${r.existing ? 'already filed' : 'filed'} ${r.id}: ${r.file}`);
    } else if (cmd === 'import') {
      const [source, file] = rest;
      if (!file) throw new Refusal('usage: dibber import github|linear|jira <export> [--source-url URL]');
      const r = importTickets(root, source, resolve(cwd, file), flags['source-url']);
      if (flags.json) json(r);
      else stdout.push(`imported ${r.length} ticket${r.length === 1 ? '' : 's'}`);
    } else if (cmd === 'claim') {
      if (!rest[0]) throw new Refusal('which ticket? dibber claim <id>');
      const r = claim(root, rest[0], { as: flags.as, force: flags.force });
      if (flags.json) json(r);
      else {
        stdout.push(`${r.id} is in progress (advisory: a claim here is not a lock)`);
        if (r.assignee === null) stdout.push("the store's item.schema.json does not allow `assignee`: the claim is in the Status note only");
      }
    } else if (cmd === 'set' || cmd === 'done') {
      const id = rest[0];
      const status = cmd === 'done' ? 'done' : rest[1];
      if (!id || (!status && !flags.field?.length)) throw new Refusal(cmd === 'done' ? 'which ticket? dibber done <id>' : 'dibber set <id> <status>');
      const r = setStatus(root, id, status, { pr: flags.pr, note: flags.note, fields: flags.field });
      if (flags.json) json(r);
      else stdout.push(`${r.id} is ${r.status}: ${r.file}`);
    } else if (cmd === 'edit') {
      if (!rest[0]) throw new Refusal('which ticket? dibber edit <id> --title "…" | --depends-on ID,… | --project P | …');
      const either = (value, none, name) => {
        if (value !== undefined && flags[none]) throw new Refusal(`give --${name} or --${none}, not both`);
        return flags[none] ? null : value;
      };
      const r = editTicket(root, rest[0], {
        title: flags.title,
        description: either(flags.description, 'no-description', 'description'),
        dependsOn: flags['depends-on'] === undefined ? undefined : csv(flags['depends-on']),
        addDependencies: (flags['add-dependency'] ?? []).flatMap(csv),
        removeDependencies: (flags['remove-dependency'] ?? []).flatMap(csv),
        parent: either(flags.parent, 'no-parent', 'parent'),
        order: either(flags.order, 'no-order', 'order'),
        type: either(flags.type, 'no-type', 'type'),
        tags: flags.tags === undefined ? undefined : csv(flags.tags),
        addTags: (flags['add-tag'] ?? []).flatMap(csv),
        removeTags: (flags['remove-tag'] ?? []).flatMap(csv),
        project: either(flags.project, 'no-project', 'project'),
        repos: flags.repos === undefined ? undefined : csv(flags.repos),
        notBefore: either(flags['not-before'], 'no-not-before', 'not-before'),
        fields: flags.field, unset: flags.unset, note: flags.note,
      });
      if (flags.json) json(r);
      else {
        if (!r.changed.length) stdout.push(`${r.id} already says that; nothing changed`);
        else stdout.push(`${r.id}: ${r.changed.map((c) => c.key).join(', ')} changed: ${r.file}`);
        for (const n of r.notes) stderr.push(`dibber: ${n}`);
      }
    } else if (cmd === 'init') {
      let prefix = flags.prefix;
      if (!prefix && !flags.yes && interactive) prefix = (await ask('Ticket id prefix (e.g. APP for APP-1)?', defaultPrefix(root))).toUpperCase();
      const r = init(root, { prefix, ids: flags.ids, store: flags.store, agents: !flags['no-agents'], updateSkills: flags['update-skills'], linkSkills: flags['link-skills'], immediatelyRun: !flags['no-immediately-run'] });
      if (flags.json) json(r);
      else {
        for (const f of r.created) stdout.push(`  created ${f}`);
        for (const f of r.updated) stdout.push(`  updated ${f}`);
        for (const f of r.repaired) stdout.push(`  repaired ${f} (it was broken; written again)`);
        for (const f of r.skipped) stdout.push(`  kept    ${f} (already there)`);
        stdout.push(`\nDibber is set up: tickets in ${r.store}/, ids ${r.ids === 'random' ? `${r.prefix}-<random>` : `${r.prefix}-1, ${r.prefix}-2, …`}\nNext: ask your agent "what's on the board?", or run: dibber list`);
        if (r.created.includes(`${r.store}/immediately.run.json`)) {
          stdout.push(`Once pushed to a public GitHub repository, the board opens at https://immediately.run/present/github/${r.repo ?? '<owner>/<repo>'}/main/bundle/${r.store}/home.mdx`);
        }
      }
    } else {
      throw new Refusal(`unknown command \`${cmd}\`; dibber --help lists them`);
    }
  } catch (e) {
    if (!(e instanceof Refusal) && !(e instanceof Error && /prefix/.test(e.message))) throw e;
    stderr.push(`dibber: ${e.message}`);
    code = 2;
  }
  return { code, stdout: stdout.join('\n'), stderr: stderr.join('\n') };
}
