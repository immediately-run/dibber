// coordinator.mjs — ask the coordinator where its tickets stand ([DIB-35](../tickets/DIB-35.md)).
// `coordinator.status` in .dibber/config.json is run from the repository root; its answer is
// data: checked, bounded and shown, never acted on beyond `state` and `closed`.

import { execFileSync } from 'node:child_process';

const MAX_TEXT = 200;
// Text a terminal would act on does not reach one.
const plain = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, MAX_TEXT) : '');

/**
 * The coordinator's state of `ids`: `{ states: Map(id → { state, closed, reason }), error }`.
 * With no query configured, or one that fails, `states` is empty and nothing throws.
 */
export function coordinatorStates(root, store, ids) {
  const argv = store.settings.raw?.coordinator?.status;
  const states = new Map();
  if (!ids.length || argv === undefined) return { states, error: null };
  if (!Array.isArray(argv) || !argv[0] || !argv.every((arg) => typeof arg === 'string')) {
    return { states, error: 'coordinator.status must be an executable and its arguments' };
  }
  const args = argv.includes('<ids>') ? argv.flatMap((arg) => (arg === '<ids>' ? ids : [arg])) : [...argv, ...ids];
  let answer;
  try {
    answer = JSON.parse(execFileSync(args[0], args.slice(1), {
      cwd: root, encoding: 'utf8', timeout: 30_000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
    }));
  } catch {
    return { states, error: 'the coordinator did not answer the status query' };
  }
  const tickets = answer?.tickets;
  if (typeof tickets !== 'object' || tickets === null || Array.isArray(tickets)) {
    return { states, error: 'the coordinator’s status answer has no `tickets` object' };
  }
  for (const id of ids) {
    const t = Object.hasOwn(tickets, id) ? tickets[id] : undefined;
    const state = plain(t?.state);
    if (!state || typeof t.closed !== 'boolean') continue; // not answered: the ticket stays coordinated
    states.set(id, { state, closed: t.closed, reason: plain(t.reason) });
  }
  return { states, error: null };
}
