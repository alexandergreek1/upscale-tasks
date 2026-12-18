// Acceptance: 337 records, one due change = one field transfer, no change = zero records.
// Real HTTP traces printed (method, path, request bytes, response bytes, records).
'use strict';
const assert = require('assert');
const BASE = process.env.PB_URL || 'http://127.0.0.1:8091';
const TOK = 'test-android-token-0001';
async function req(method, path, body) {
  const payload = body ? JSON.stringify(body) : undefined;
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', 'X-UpScale-Token': TOK }, body: payload });
  const text = await r.text();
  console.log(`TRACE ${method} ${path} reqBytes=${payload ? Buffer.byteLength(payload) : 0} respBytes=${Buffer.byteLength(text)} status=${r.status}`);
  return { status: r.status, json: JSON.parse(text), text };
}
(async () => {
  const listId = 'delta-trace-list';
  let cursor = 0;
  let r = await req('POST', '/api/upscale/sync', { epoch: 1, cursor, ops: [{ opId: 'dt-list', kind: 'create', entity: 'list', entityId: listId, baseRev: 0, fields: { name: 'DeltaTrace' } }] });
  cursor = r.json.cursor;
  for (let i = 0; i < 337; i += 100) {
    const ops = [];
    for (let j = i; j < Math.min(337, i + 100); j++)
      ops.push({ opId: 'dt-create-' + j, kind: 'create', entity: 'task', entityId: 'dt-task-' + j, baseRev: 0, fields: { title: 'Εργασία ' + j, list_id: listId, due: '2026-12-24' } });
    r = await req('POST', '/api/upscale/sync', { epoch: 1, cursor, ops });
    assert.strictEqual(r.json.acked.length, ops.length);
    cursor = r.json.cursor;
  }
  const snap = await req('GET', '/api/upscale/snapshot');
  console.log('snapshot tasks>=337:', snap.json.tasks.length);
  assert.ok(snap.json.tasks.length >= 337);
  cursor = snap.json.cursor;

  // One due change: upload exactly one field of one record.
  const one = await req('POST', '/api/upscale/sync', { epoch: 1, cursor, ops: [{ opId: 'dt-due-1', kind: 'update', entity: 'task', entityId: 'dt-task-7', baseRev: 1, fields: { due: '2026-12-25' } }] });
  console.log('one-change acked', one.json.acked.length, 'changes', one.json.changes.length,
    'changed_fields', JSON.stringify(one.json.changes[0].changed_fields), 'snapshot', one.json.changes[0].snapshot);
  assert.strictEqual(one.json.changes.length, 1);
  assert.deepStrictEqual(Object.keys(one.json.changes[0].changed_fields), ['due']);
  assert.strictEqual(one.json.changes[0].snapshot, null);
  cursor = one.json.cursor;

  // No change: zero records both ways.
  const none = await req('POST', '/api/upscale/sync', { epoch: 1, cursor, ops: [] });
  console.log('no-change acked', none.json.acked.length, 'changes', none.json.changes.length, 'cursor', none.json.cursor);
  assert.strictEqual(none.json.acked.length, 0);
  assert.strictEqual(none.json.changes.length, 0);

  // Agent Room delta: only new after cursor.
  const m0 = await req('GET', '/api/upscale/messages?since=0&thread_id=main');
  const mc = m0.json.cursor || 0;
  await req('POST', '/api/upscale/messages', { opId: 'dt-msg-1', thread_id: 'main', recipient: 'jessica', body_md: 'delta trace' });
  const m1 = await req('GET', '/api/upscale/messages?since=' + mc + '&thread_id=main');
  assert.strictEqual(m1.json.messages.length, 1);
  const m2 = await req('GET', '/api/upscale/messages?since=' + m1.json.cursor + '&thread_id=main');
  assert.strictEqual(m2.json.messages.length, 0);
  console.log('DELTA TRACE OK: 337 records, 1 field change, 0 records on no-change');
})().catch(e => { console.error(e); process.exit(1); });
