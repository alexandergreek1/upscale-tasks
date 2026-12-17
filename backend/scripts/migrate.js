#!/usr/bin/env node
// UpScale Tasks 6.0 migration + rescue tool. No data loss, idempotent.
// Sources:
//   --sheet file.json|file.csv   Sheet "App Tasks" export (array of rows/objects)
//   --rescue file.json           Client IndexedDB export {tasks:[...], outbox:[{id,opId}]}
//                                (pending changes, e.g. 294 — rescued first, never dropped)
// Target: --base https://tasks.upscalegroup.eu --token <actor-token>  (or env UT_BASE/UT_TOKEN)
// Options: --dry-run  --expect-pending N  --report file.json
// Integrity: counts + sha256 of canonical normalized source vs server snapshot after.
'use strict';
const fs = require('fs');
const crypto = require('crypto');

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) { const k = a.slice(2); args[k] = (process.argv[i + 1] && !process.argv[i + 1].startsWith('--')) ? process.argv[++i] : true; }
}
const BASE = (args.base || process.env.UT_BASE || '').replace(/\/$/, '');
const TOKEN = args.token || process.env.UT_TOKEN || '';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const detId = (ns, name) => { const h = sha(ns + '|' + name); return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`; };
const listIdFor = (name) => detId('upscale-list', String(name || 'Εργασίες').trim());
const truthy = (v) => v === true || /^(true|1|yes|ναι)$/i.test(String(v ?? '').trim());

function parseCSV(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',' || c === ';') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim()));
}
const SHEET_COLS = ['id','title','due','list','category','sos','done','notes','steps','repeat','reminder','my_day','archived','deleted','sort_order','updated_at'];
function loadSheet(path) {
  const text = fs.readFileSync(path, 'utf8');
  let rows;
  if (path.endsWith('.csv')) rows = parseCSV(text);
  else { const d = JSON.parse(text); rows = Array.isArray(d) ? d : (d.tasks || d.rows || []); }
  if (!rows.length) return [];
  if (Array.isArray(rows[0])) {
    let header = rows[0].map(h => String(h).trim().toLowerCase());
    let start = 1;
    if (!header.includes('id') && !header.includes('title')) { header = SHEET_COLS; start = 0; }
    return rows.slice(start).map(r => Object.fromEntries(header.map((h, i) => [h, r[i]])));
  }
  return rows;
}
function loadRescue(path) {
  const d = JSON.parse(fs.readFileSync(path, 'utf8'));
  if (Array.isArray(d)) return { tasks: d, outbox: [] };
  return { tasks: d.tasks || [], outbox: d.outbox || d.pending || [] };
}
function normSteps(v) {
  if (!v) return [];
  let s = v; if (typeof s === 'string') { try { s = JSON.parse(s); } catch { return []; } }
  if (!Array.isArray(s)) return [];
  return s.map((x, i) => ({ id: String(x.id || detId('step', i + '|' + (x.text || ''))), text: String(x.text || ''), done: !!x.done }));
}
function normRepeat(v) {
  if (!v) return null;
  if (typeof v === 'object') return v;
  const s = String(v).trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch { return s; }
}
function normalize(raw, source) {
  const listName = String(raw.list || raw.list_name || 'Εργασίες').trim() || 'Εργασίες';
  const id = String(raw.id || detId('upscale-task', source + '|' + (raw.title || '') + '|' + (raw.due || '')));
  return {
    id, title: String(raw.title || '').trim(), listName, list_id: listIdFor(listName),
    category: String(raw.category || ''), due: String(raw.due || '').slice(0, 10) || null,
    reminder_at: String(raw.reminder || raw.reminder_at || '') || null,
    timezone: 'Europe/Athens', sos: truthy(raw.sos), done: truthy(raw.done),
    notes: String(raw.notes || ''), steps: normSteps(raw.steps), repeat: normRepeat(raw.repeat),
    my_day_date: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.myDayDate || raw.my_day || '')) ? String(raw.myDayDate || raw.my_day) : null,
    archived: truthy(raw.archived), deleted: truthy(raw.deleted),
    sort_order: Number(raw.order ?? raw.sort_order ?? 0) || 0,
    updatedAt: Number(raw.updatedAt ?? raw.updated_at ?? 0) || 0, source,
  };
}
function canonical(tasks) {
  return tasks.map(t => [t.id, t.title, t.list_id, t.due || '', t.reminder_at || '', t.done, t.deleted,
    t.notes, JSON.stringify(t.steps), JSON.stringify(t.repeat)].join('|')).sort().join('\n');
}
async function api(method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', 'X-UpScale-Token': TOKEN }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  if (!r.ok) throw new Error(method + ' ' + path + ' -> ' + r.status + ' ' + text.slice(0, 300));
  return json;
}
(async () => {
  if (!args.sheet && !args.rescue) { console.error('need --sheet and/or --rescue'); process.exit(2); }
  const sheetTasks = args.sheet ? loadSheet(args.sheet).filter(r => r.title || r.id).map(r => normalize(r, 'sheet')) : [];
  let rescueTasks = [], pendingIds = [];
  if (args.rescue) {
    const r = loadRescue(args.rescue);
    rescueTasks = r.tasks.filter(t => t && (t.title || t.id)).map(t => normalize(t, 'rescue'));
    pendingIds = r.outbox.map(o => String(o.id || o)).filter(Boolean);
  }
  const pendingSet = new Set(pendingIds);
  const missingPending = pendingIds.filter(id => !rescueTasks.some(t => t.id === id));
  // Merge: rescue (pending, newest device state) wins over sheet for same id.
  const byId = new Map();
  for (const t of sheetTasks) byId.set(t.id, t);
  for (const t of rescueTasks) {
    const prev = byId.get(t.id);
    if (!prev || pendingSet.has(t.id) || t.updatedAt >= prev.updatedAt) byId.set(t.id, t);
  }
  const tasks = [...byId.values()];
  const lists = [...new Map(tasks.map(t => [t.list_id, t.listName])).entries()]
    .map(([id, name]) => ({ id, name }));
  const before = {
    sheet: sheetTasks.length, rescue: rescueTasks.length, pending: pendingIds.length,
    missingPending, merged: tasks.length, lists: lists.length,
    done: tasks.filter(t => t.done).length, deleted: tasks.filter(t => t.deleted).length,
    withDue: tasks.filter(t => t.due).length, withReminder: tasks.filter(t => t.reminder_at).length,
    withNotes: tasks.filter(t => t.notes).length, withRepeat: tasks.filter(t => t.repeat).length,
    hash: sha(canonical(tasks)),
  };
  console.log('BEFORE', JSON.stringify(before));
  if (args['expect-pending'] && pendingIds.length !== Number(args['expect-pending'])) {
    console.error('pending count mismatch: got ' + pendingIds.length + ' expected ' + args['expect-pending']); process.exit(1);
  }
  if (missingPending.length) { console.error('pending ids without task body (would lose data):', missingPending); process.exit(1); }
  if (args['dry-run']) { console.log('DRY RUN: no writes'); return; }
  if (!BASE || !TOKEN) { console.error('need --base and --token (or UT_BASE/UT_TOKEN)'); process.exit(2); }

  const snap0 = await api('GET', '/api/upscale/snapshot');
  const revOf = new Map([...(snap0.tasks || []), ...(snap0.lists || [])].map(x => [x.id, x.rev]));
  let cursor = snap0.cursor || 0;
  const ops = [];
  for (const l of lists) {
    if (!revOf.has(l.id)) ops.push({ opId: detId('migrate-op', 'list|' + l.id), kind: 'create', entity: 'list', entityId: l.id, baseRev: 0, fields: { name: l.name } });
  }
  for (const t of tasks) {
    const fields = { title: t.title, list_id: t.list_id, category: t.category, due: t.due,
      reminder_at: t.reminder_at, timezone: t.timezone, sos: t.sos, notes: t.notes,
      steps: t.steps, repeat: t.repeat, my_day_date: t.my_day_date, archived: t.archived, sort_order: t.sort_order };
    const exists = revOf.has(t.id);
    ops.push({ opId: detId('migrate-op', t.source + '|' + t.id + '|' + t.updatedAt + '|' + sha(canonical([t])).slice(0, 12)),
      kind: exists ? 'update' : 'create', entity: 'task', entityId: t.id,
      baseRev: exists ? revOf.get(t.id) : 0, fields });
  }
  let acked = 0, rejected = [];
  for (let i = 0; i < ops.length; i += 50) {
    const r = await api('POST', '/api/upscale/sync', { epoch: snap0.epoch || 1, cursor, ops: ops.slice(i, i + 50) });
    cursor = r.cursor; acked += (r.acked || []).length; rejected.push(...(r.rejected || []));
  }
  // done/deleted are protected: apply via complete/delete kinds after create/update.
  const snap1 = await api('GET', '/api/upscale/snapshot');
  const rev1 = new Map((snap1.tasks || []).map(x => [x.id, x]));
  const ops2 = [];
  for (const t of tasks) {
    const cur = rev1.get(t.id); if (!cur) continue;
    if (t.done && !cur.done) ops2.push({ opId: detId('migrate-op', 'complete|' + t.id + '|' + t.updatedAt), kind: 'complete', suppressOccurrence: true, entity: 'task', entityId: t.id, baseRev: cur.rev, fields: {} });
    if (t.deleted && !cur.deleted) ops2.push({ opId: detId('migrate-op', 'delete|' + t.id + '|' + t.updatedAt), kind: 'delete', entity: 'task', entityId: t.id, baseRev: cur.rev + (t.done && !cur.done ? 1 : 0), fields: {} });
  }
  for (let i = 0; i < ops2.length; i += 50) {
    const r = await api('POST', '/api/upscale/sync', { epoch: snap1.epoch || 1, cursor, ops: ops2.slice(i, i + 50) });
    cursor = r.cursor; acked += (r.acked || []).length; rejected.push(...(r.rejected || []));
  }
  const snap2 = await api('GET', '/api/upscale/snapshot');
  const serverTasks = (snap2.tasks || []).filter(t => byId.has(t.id)).map(t => normalize({
    ...t, list: (snap2.lists || []).find(l => l.id === t.list_id)?.name || '', reminder: t.reminder_at,
    myDayDate: t.my_day_date, order: t.sort_order,
  }, 'server'));
  // normalize() recomputes list_id from name — same deterministic id, ok.
  const after = { tasks: serverTasks.length, lists: (snap2.lists || []).filter(l => lists.some(x => x.id === l.id)).length,
    done: serverTasks.filter(t => t.done).length, deleted: serverTasks.filter(t => t.deleted).length,
    hash: sha(canonical(serverTasks)), acked, rejected };
  console.log('AFTER', JSON.stringify(after));
  const report = { before, after, ok: after.tasks === before.merged && after.hash === before.hash && !rejected.length };
  if (args.report) fs.writeFileSync(args.report, JSON.stringify(report, null, 2));
  if (!report.ok) { console.error('INTEGRITY MISMATCH — investigate before cutover'); process.exit(1); }
  console.log('MIGRATION INTEGRITY OK');
})().catch(e => { console.error('MIGRATE FAIL', e.message); process.exit(1); });
