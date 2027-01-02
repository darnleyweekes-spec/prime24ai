// Run on the private API host. The output contains inquiry contact details; do not publish it.
import { openIntakeStore } from './server.mjs';
import { existsSync } from 'node:fs';
const [action, path, days] = process.argv.slice(2);
if (!path || !existsSync(path) || !['list', 'purge'].includes(action)) {
  throw new Error('Usage: node intake-server/queue.mjs list /private/inquiries.sqlite | purge /private/inquiries.sqlite DAYS');
}
if (action === 'purge' && (!Number.isInteger(Number(days)) || Number(days) < 1)) throw new Error('Set a positive retention period in days');
const store = openIntakeStore(path);
try {
  if (action === 'list') console.log(JSON.stringify(store.list(), null, 2));
  else console.log(JSON.stringify({ removed: store.removeBefore(Date.now() - Number(days) * 86400000) }));
} finally { store.close(); }
