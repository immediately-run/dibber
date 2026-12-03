// Upgrade a store in place while preserving ticket paths and bodies ([DIB-27](../tickets/DIB-27.md)).
import { readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { checkStore, legacyPageKind, TICKET_SCHEMA } from './check.mjs';
import { splitFrontmatter, readStore, LIVE, COORDINATED, hasCoordinator, SPEC_VERSION } from './store.mjs';
import { Refusal } from './tickets.mjs';

// Only the status line changes, so a large store's migration reads as one line a ticket.
function toOrchestrator(store) {
  if (!hasCoordinator(store.settings)) throw new Refusal('--to-orchestrator needs a `coordinator` in .dibber/config.json');
  return store.tickets.filter((t) => LIVE.includes(t.meta.status)).map((entry) => {
    const { body, raw, doc } = splitFrontmatter(entry.text);
    const line = raw.replace(/^status:[^\r\n]*/m, `status: ${COORDINATED}`);
    let text = entry.text.replace(raw, () => line);
    const again = splitFrontmatter(text);
    if (again?.meta?.status !== COORDINATED || JSON.stringify({ ...again.meta, status: 0 }) !== JSON.stringify({ ...entry.meta, status: 0 }) || again.body !== body) {
      doc.set('status', COORDINATED);
      text = `---\n${doc.toString({ lineWidth: 0, flowCollectionPadding: false })}---\n${body}`;
    }
    return { entry, text };
  });
}

const olderThan = (a, b) => {
  const [am, an] = a.split('.').map(Number);
  const [bm, bn] = b.split('.').map(Number);
  return am < bm || (am === bm && an < bn);
};

export function migrateStore(root, opts = {}) {
  const store = readStore(root);
  if (!store.exists) throw new Refusal(`there is no store at ${store.storeRel}/`);
  const updates = opts.toOrchestrator ? toOrchestrator(store) : [];

  if (!opts.toOrchestrator) for (const entry of [...store.pages, ...store.tickets]) {
    const { doc, body, meta } = splitFrontmatter(entry.text);
    const kind = legacyPageKind(meta);
    if (kind !== undefined) {
      doc.set('page', kind);
      doc.delete('kind');
    } else if (meta.id !== undefined && meta.status !== undefined && meta.page === undefined) {
      if (!Object.hasOwn(meta, 'type') || TICKET_SCHEMA.properties.type.enum.includes(meta.type)) continue;
      if (Object.hasOwn(meta, 'legacy_type')) {
        throw new Refusal(`${entry.file} already has legacy_type; resolve the two values before migrating`);
      }
      doc.set('legacy_type', doc.get('type', true));
      doc.delete('type');
    } else continue;
    updates.push({ entry, text: `---\n${doc.toString({ lineWidth: 0 })}---\n${body}` });
  }

  // R-DIB-15: a migrated store follows this reader's version ([DIB-38](../tickets/DIB-38.md)).
  const { settings } = store;
  if (!opts.toOrchestrator && settings.path && !settings.error && typeof settings.raw?.spec === 'string' &&
      /^[0-9]+\.[0-9]+$/.test(settings.raw.spec) && olderThan(settings.raw.spec, SPEC_VERSION)) {
    const text = readFileSync(settings.path, 'utf8');
    const entry = { path: settings.path, text, file: relative(root, settings.path) };
    updates.push({ entry, text: JSON.stringify({ ...settings.raw, spec: SPEC_VERSION }, null, 2) + '\n' });
  }

  if (!updates.length) return [];
  const written = [];
  try {
    for (const { entry, text } of updates) {
      written.push(entry);
      writeFileSync(entry.path, text);
    }
    const { errors } = checkStore(root);
    if (errors.length) {
      throw new Refusal(errors.map(({ file, message }) => `${file}: ${message}`).join('\n'));
    }
  } catch (error) {
    for (const entry of written) writeFileSync(entry.path, entry.text);
    throw new Refusal(`migration failed: ${error.message}`);
  }
  return updates.map(({ entry }) => entry.file);
}
