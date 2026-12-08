// coordinator.mjs — ask the coordinator where its tickets stand ([DIB-35](../tickets/DIB-35.md)).
// `coordinator.status` in .dibber/config.json is run from the repository root; its answer is
// data: checked, bounded and shown, never acted on beyond `state` and `closed`.

import { execFileSync } from 'node:child_process';

const MAX_TEXT = 200;
// Text a terminal would act on does not reach one.
const plain = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, MAX_TEXT) : '');

/**
 * Why a coordinator command failed, from `execFileSync`'s error: that it timed out, could not
 * start, or exited with a status or a signal, then the last line it wrote to stderr. The stderr
 * text is the coordinator's, so it is bounded and made plain like its answers.
 */
export function describeFailure(err) {
  const stderr = typeof err?.stderr === 'string' ? err.stderr : Buffer.isBuffer(err?.stderr) ? err.stderr.toString('utf8') : '';
  const said = plain(stderr.trimEnd().split(/\r?\n/).at(-1));
  let how;
  if (err?.code === 'ETIMEDOUT') how = 'timed out';
  else if (err?.code === 'ENOENT') how = 'was not found';
  else if (err?.code === 'EACCES') how = 'could not be run';
  else if (err?.code === 'ENOBUFS') how = 'wrote more output than is allowed';
  else if (typeof err?.status === 'number') how = `exited with status ${err.status}`;
  else if (err?.signal) how = `was stopped by ${err.signal}`;
  else how = 'failed';
  return said ? `${how}: ${said}` : how;
}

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
  let output;
  try {
    output = execFileSync(args[0], args.slice(1), {
      cwd: root, encoding: 'utf8', timeout: 30_000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    return { states, error: `the coordinator did not answer the status query: it ${describeFailure(err)}` };
  }
  let answer;
  try {
    answer = JSON.parse(output);
  } catch {
    return { states, error: 'the coordinator’s status answer is not JSON' };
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
