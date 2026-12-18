// UpScale Tasks 6.0 — PocketBase 0.43.1 JSVM module.
// Required inside each routerAdd handler (isolated handler scope).
// No Node.js APIs: no require('crypto'), no Buffer. Uses $security.sha256.
// All writes run inside $app.runInTransaction(txApp => ...) — real SQLite tx.

var TASK_FIELDS = ["title","list_id","category","due","reminder_at","timezone","sos","done","notes","steps","repeat","my_day_date","archived","sort_order"];
var LIST_FIELDS = ["name","color","icon","sort_order"];
// Server-managed: forbidden in client-supplied fields for ANY kind.
// deleted/done_at change only via delete/restore/complete kinds.
var PROTECTED = ["id","uuid","deleted","done_at","rev","server_seq","field_revs",
  "created_by","updated_by","created_at","updated_at","reminder_version","created","updated"];

function jsonField(rec, name, fallback) {
  try {
    var str = rec.getString(name);
    if (str) return JSON.parse(str);
  } catch (_) {}
  try { var v = rec.get(name); if (v !== undefined && v !== null) return clone(v); } catch (_) {}
  return fallback;
}
function nowISO() { return new Date().toISOString(); }
function clone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
function detId(ns, name) {
  var h = $security.sha256(ns + "|" + name);
  // format first 32 hex chars as uuid, version/variant nibbles fixed (deterministic)
  return h.slice(0,8) + "-" + h.slice(8,12) + "-5" + h.slice(13,16) + "-a" + h.slice(17,20) + "-" + h.slice(20,32);
}
function occurrenceId(taskId, date) { return detId("upscale-occurrence", taskId + "|" + date); }
function emailTaskId(msgId) { return detId("upscale-email", msgId); }

function actorFrom(e) {
  // PocketBase reserves Authorization for its own JWT and rejects unknown
  // Bearer tokens before handlers run, so actor tokens use X-UpScale-Token.
  var h = "";
  try { var xt = e.request.header.get("X-UpScale-Token") || ""; if (xt) h = "Bearer " + xt; } catch (_) {}
  if (!h) {
    // SSE EventSource cannot set headers: allow ?token= for /events only (checked by caller path)
    try {
      var q = e.request.url.query();
      if (e.request.url.path === "/api/upscale/events" && q.get("token")) h = "Bearer " + q.get("token");
    } catch (_) {}
  }
  if (h.indexOf("Bearer ") !== 0) return null;
  var hash = $security.sha256(h.slice(7));
  try {
    var rec = $app.findFirstRecordByFilter("ut_actors", "token_hash = {:h}", { h: hash });
    if (!rec || rec.get("revoked_at")) return null;
    var scopes = jsonField(rec, "scopes", []);
    if (!Array.isArray(scopes)) scopes = [];
    return {
      id: rec.get("actor_id"), kind: rec.get("kind") || "device",
      scopes: scopes, max_deletes_per_day: rec.get("max_deletes_per_day") || 20,
    };
  } catch (err) { return null; }
}
function hasScope(actor, scope) {
  if (!actor) return false;
  if (actor.scopes.indexOf("*") >= 0) return true;
  return actor.scopes.indexOf(scope) >= 0;
}
function scopeFor(op) {
  if (op.kind === "create") return op.entity === "task" ? "tasks:create" : "lists:create";
  if (op.kind === "delete") return op.entity === "task" ? "tasks:delete" : "lists:update";
  if (op.kind === "restore") return op.entity === "task" ? "tasks:restore" : "lists:update";
  if (op.kind === "complete") return "tasks:complete";
  return op.entity === "task" ? "tasks:update" : "lists:update";
}

function collName(entity) { return entity === "task" ? "ut_tasks" : "ut_lists"; }
function findByUuid(app, entity, uuid) {
  try { return app.findFirstRecordByFilter(collName(entity), "uuid = {:u}", { u: uuid }); }
  catch (_) { return null; }
}
function getState(app) {
  var recs = app.findRecordsByFilter("ut_sync_state", "", "", 1, 0);
  if (recs.length) return recs[0];
  var c = app.findCollectionByNameOrId("ut_sync_state");
  var r = new Record(c);
  r.set("sync_epoch", 1); r.set("next_server_seq", 1); r.set("schema_version", 6);
  app.save(r);
  return r;
}
function recToObj(entity, rec) {
  if (!rec) return null;
  var fields = entity === "task" ? TASK_FIELDS : LIST_FIELDS;
  var o = { id: rec.get("uuid"), entity: entity };
  for (var i = 0; i < fields.length; i++) {
    var v = rec.get(fields[i]);
    o[fields[i]] = (fields[i] === "steps" || fields[i] === "repeat") ? jsonField(rec, fields[i], null) : (v === undefined ? null : clone(v));
  }
  if (entity === "task") { o.done_at = rec.get("done_at") || null; o.reminder_version = rec.get("reminder_version") || 1; }
  o.deleted = !!rec.get("deleted");
  o.rev = rec.get("rev") || 0;
  o.server_seq = rec.get("server_seq") || 0;
  o.field_revs = jsonField(rec, "field_revs", {});
  o.created_by = rec.get("created_by") || null;
  o.updated_by = rec.get("updated_by") || null;
  o.created_at = rec.get("created_at") || null;
  o.updated_at = rec.get("updated_at") || null;
  return o;
}
function validate(entity, fields, app) {
  var allowed = entity === "task" ? TASK_FIELDS : LIST_FIELDS;
  var keys = Object.keys(fields);
  for (var i = 0; i < keys.length; i++) {
    if (PROTECTED.indexOf(keys[i]) >= 0) return "protected field " + keys[i];
    if (allowed.indexOf(keys[i]) < 0) return "unknown field " + keys[i];
  }
  if (entity === "task") {
    if (fields.title !== undefined && (!String(fields.title).trim() || String(fields.title).length > 500)) return "invalid title";
    if (fields.notes !== undefined && fields.notes !== null && String(fields.notes).length > 20000) return "notes too long";
    if (fields.due && !/^\d{4}-\d{2}-\d{2}$/.test(fields.due)) return "invalid due";
    if (fields.list_id) {
      var l = findByUuid(app, "list", fields.list_id);
      if (!l || l.get("deleted")) return "list not found";
    }
    if (fields.steps !== undefined && fields.steps !== null) {
      if (!Array.isArray(fields.steps)) return "invalid steps";
      var seen = {};
      for (var s = 0; s < fields.steps.length; s++) {
        if (!fields.steps[s].id || seen[fields.steps[s].id]) return "invalid step id";
        seen[fields.steps[s].id] = true;
      }
    }
  } else {
    if (fields.name !== undefined && !String(fields.name).trim()) return "invalid name";
  }
  return null;
}
function mergeSteps(a, b) {
  var m = {}, out = [], i;
  a = a || []; b = b || [];
  for (i = 0; i < a.length; i++) { m[a[i].id] = a[i]; out.push(a[i]); }
  for (i = 0; i < b.length; i++) if (!m[b[i].id]) out.push(b[i]);
  return out;
}
function nextDue(due, repeat) {
  if (!due || !repeat) return null;
  var freq = repeat, interval = 1;
  if (typeof repeat === "object") { freq = repeat.freq || repeat.type || ""; interval = repeat.interval || 1; }
  var p = due.split("-"), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  if (freq === "daily") d.setUTCDate(d.getUTCDate() + interval);
  else if (freq === "weekly") d.setUTCDate(d.getUTCDate() + 7 * interval);
  else if (freq === "monthly") d.setUTCMonth(d.getUTCMonth() + interval);
  else if (freq === "yearly") d.setUTCFullYear(d.getUTCFullYear() + interval);
  else return null;
  var mm = String(d.getUTCMonth() + 1); if (mm.length < 2) mm = "0" + mm;
  var dd = String(d.getUTCDate()); if (dd.length < 2) dd = "0" + dd;
  return d.getUTCFullYear() + "-" + mm + "-" + dd;
}

// Persist one entity change inside tx: record + change_log + audit. Returns seq.
function persistChange(tx, stateRec, actor, entity, opId, kind, before, next, changedFields, conflict) {
  var seq = stateRec.get("next_server_seq") || 1;
  stateRec.set("next_server_seq", seq + 1);
  tx.save(stateRec);
  next.server_seq = seq;
  var rec = findByUuid(tx, entity, next.id);
  if (!rec) {
    rec = new Record(tx.findCollectionByNameOrId(collName(entity)));
    rec.set("uuid", next.id);
  }
  var fields = entity === "task" ? TASK_FIELDS : LIST_FIELDS;
  for (var i = 0; i < fields.length; i++) {
    if (next[fields[i]] !== undefined) rec.set(fields[i], next[fields[i]]);
  }
  if (entity === "task") { rec.set("done_at", next.done_at || ""); rec.set("reminder_version", next.reminder_version || 1); }
  rec.set("deleted", !!next.deleted);
  rec.set("rev", next.rev);
  rec.set("server_seq", seq);
  rec.set("field_revs", next.field_revs || {});
  rec.set("created_by", next.created_by || actor.id);
  rec.set("updated_by", actor.id);
  rec.set("created_at", next.created_at || next.updated_at);
  rec.set("updated_at", next.updated_at);
  tx.save(rec);

  var log = new Record(tx.findCollectionByNameOrId("ut_change_log"));
  log.set("server_seq", seq); log.set("entity", entity); log.set("entity_id", next.id);
  log.set("op_id", opId); log.set("actor_id", actor.id);
  log.set("changed_fields", changedFields); log.set("snapshot", clone(next));
  log.set("rev_after", next.rev); log.set("deleted_after", !!next.deleted);
  log.set("created_at", next.updated_at);
  tx.save(log);

  var aud = new Record(tx.findCollectionByNameOrId("ut_audit"));
  aud.set("server_seq", seq); aud.set("actor_id", actor.id); aud.set("action", kind);
  aud.set("entity", entity); aud.set("entity_id", next.id);
  aud.set("before_json", before || null); aud.set("after_json", clone(next));
  aud.set("conflict_json", conflict || null); aud.set("op_id", opId);
  aud.set("created_at", next.updated_at);
  tx.save(aud);
  return seq;
}
function saveOp(tx, actor, op, result) {
  var r = new Record(tx.findCollectionByNameOrId("ut_ops"));
  r.set("op_id", op.opId); r.set("actor_id", actor ? actor.id : "");
  r.set("entity", op.entity || ""); r.set("entity_id", op.entityId || "");
  r.set("kind", op.kind || ""); r.set("result", result.result);
  r.set("result_json", result); r.set("server_seq", result.serverSeq || 0);
  r.set("created_at", nowISO());
  tx.save(r);
}

// Apply one op inside tx. Returns result object (also persisted in ut_ops).
function applyOp(tx, stateRec, actor, op) {
  var now = nowISO();
  if (!op || !op.opId || !op.entityId || (op.entity !== "task" && op.entity !== "list") ||
      ["create","update","complete","delete","restore"].indexOf(op.kind) < 0) {
    var bad = { opId: op && op.opId ? op.opId : "", result: "rejected", reason: "invalid op" };
    if (bad.opId) saveOp(tx, actor, op, bad);
    return bad;
  }
  // idempotency: persistent opId
  try {
    var prev = tx.findFirstRecordByFilter("ut_ops", "op_id = {:o}", { o: op.opId });
    if (prev) {
      var pr = jsonField(prev, "result_json", null) || { opId: op.opId, result: prev.get("result") };
      pr.duplicate = true;
      return pr;
    }
  } catch (_) {}
  function reject(reason) {
    var r = { opId: op.opId, result: "rejected", reason: reason };
    saveOp(tx, actor, op, r);
    return r;
  }
  var scope = scopeFor(op);
  if (!hasScope(actor, scope) && !(op.kind === "restore" && hasScope(actor, "tasks:delete"))) {
    return reject("missing scope " + scope);
  }
  var rawFields = op.fields || {};
  var verr = validate(op.entity, rawFields, tx);
  if (verr) return reject(verr);
  var fields = clone(rawFields);

  var curRec = findByUuid(tx, op.entity, op.entityId);
  var cur = recToObj(op.entity, curRec);
  if (op.kind === "create") {
    if (cur) return reject("already exists");
    if ((op.baseRev || 0) !== 0) return reject("baseRev must be 0 for create");
    if (op.entity === "task" && !fields.title) return reject("invalid title");
    if (op.entity === "list" && !fields.name) return reject("invalid name");
  } else {
    if (!cur) return reject("not found");
    if ((op.baseRev || 0) > cur.rev) return reject("baseRev ahead of server");
  }
  if (op.kind === "delete" && actor.kind === "agent") {
    var today = now.slice(0, 10);
    var audits = tx.findRecordsByFilter("ut_audit",
      "actor_id = {:a} && action = 'delete' && created_at >= {:d}", "-server_seq", 500, 0,
      { a: actor.id, d: today });
    if (audits.length >= (actor.max_deletes_per_day || 20)) {
      return reject("delete limit reached, needs Alexandros confirmation");
    }
  }

  var before = cur ? clone(cur) : null;
  var next, conflict = null, merged = false;
  if (!cur) {
    next = { id: op.entityId, entity: op.entity, rev: 0, deleted: false, field_revs: {},
             created_at: now, created_by: actor.id };
    if (op.entity === "task") {
      next.done = false; next.done_at = null; next.archived = false; next.sos = false;
      next.steps = []; next.sort_order = 0; next.timezone = "Europe/Athens"; next.reminder_version = 1;
    } else { next.sort_order = 0; }
    var ks = Object.keys(fields);
    for (var i = 0; i < ks.length; i++) next[ks[i]] = fields[ks[i]];
  } else {
    next = clone(cur);
    var stale = (op.baseRev || 0) < cur.rev;
    var keys = Object.keys(fields);
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j], v = fields[k];
      var fieldRev = (cur.field_revs && cur.field_revs[k]) || 0;
      if (stale && fieldRev > (op.baseRev || 0) && JSON.stringify(cur[k]) !== JSON.stringify(v)) {
        merged = true;
        if (k === "steps") { next.steps = mergeSteps(cur.steps, v); continue; }
        if (k === "done" && cur.done === true && v === false) continue; // completion wins
        if (k === "my_day_date") { next.my_day_date = (v && (!cur.my_day_date || v > cur.my_day_date)) ? v : cur.my_day_date; continue; }
        conflict = conflict || {};
        conflict[k] = { kept: cur[k], incoming: v };
        continue;
      }
      if (stale) merged = true;
      next[k] = v;
    }
    if (cur.deleted && op.kind !== "restore") next.deleted = true; // tombstone: no resurrection
  }
  // kind effects (server-managed fields)
  if (op.kind === "complete") { next.done = true; next.done_at = now; }
  if (op.kind === "update" && fields.done === false && cur && cur.done) next.done_at = null;
  if (op.kind === "update" && fields.done === true && cur && !cur.done) next.done_at = now;
  if (op.kind === "delete") next.deleted = true;
  if (op.kind === "restore") next.deleted = false;
  if (op.entity === "task" && fields.reminder_at !== undefined && before &&
      fields.reminder_at !== before.reminder_at) {
    next.reminder_version = (next.reminder_version || 1) + 1;
  }
  // validate merged state
  var subset = {};
  var allowed = op.entity === "task" ? TASK_FIELDS : LIST_FIELDS;
  for (var a = 0; a < allowed.length; a++) if (next[allowed[a]] !== undefined && next[allowed[a]] !== null) subset[allowed[a]] = next[allowed[a]];
  var verr2 = validate(op.entity, subset, tx);
  if (verr2) return reject(verr2);

  next.rev = (cur ? cur.rev : 0) + 1;
  next.updated_at = now; next.updated_by = actor.id;
  next.field_revs = clone(next.field_revs || {});
  var changed = {};
  var ck = Object.keys(fields);
  for (var c = 0; c < ck.length; c++) {
    if (JSON.stringify(next[ck[c]]) !== JSON.stringify(before ? before[ck[c]] : undefined) || !before) {
      next.field_revs[ck[c]] = next.rev;
      changed[ck[c]] = next[ck[c]];
    }
  }
  if (op.kind === "complete") { next.field_revs.done = next.rev; next.field_revs.done_at = next.rev; changed.done = true; changed.done_at = next.done_at; }
  if (op.kind === "delete" || op.kind === "restore") { next.field_revs.deleted = next.rev; changed.deleted = next.deleted; }

  var seq = persistChange(tx, stateRec, actor, op.entity, op.opId, op.kind, before, next, changed, conflict);
  var result = { opId: op.opId, result: conflict ? "conflict" : (merged ? "merged" : "applied"),
                 rev: next.rev, serverSeq: seq, conflict: conflict };

  // recurring: completing creates next occurrence (deterministic id, idempotent)
  if (op.kind === "complete" && !op.suppressOccurrence && op.entity === "task" && next.repeat && next.due) {
    var nd = nextDue(next.due, next.repeat);
    if (nd) {
      var nid = occurrenceId(next.id, nd);
      if (!findByUuid(tx, "task", nid)) {
        var occ = clone(next);
        occ.id = nid; occ.due = nd; occ.done = false; occ.done_at = null; occ.deleted = false;
        occ.rev = 1; occ.my_day_date = null;
        occ.steps = (next.steps || []).map(function (s) { var x = clone(s); x.done = false; return x; });
        occ.created_at = now; occ.created_by = actor.id; occ.updated_at = now; occ.updated_by = actor.id;
        occ.field_revs = {};
        var oseq = persistChange(tx, stateRec, actor, "task", op.opId + ":occ", "create", null, occ,
                                 { title: occ.title, due: nd, repeat: occ.repeat }, null);
        result.nextOccurrence = { id: nid, due: nd, serverSeq: oseq };
      } else {
        result.nextOccurrence = { id: nid, due: nd, existing: true };
      }
    }
  }
  saveOp(tx, actor, op, result);
  return result;
}

function pullChanges(app, since, limit) {
  var recs = app.findRecordsByFilter("ut_change_log", "server_seq > {:s}", "server_seq", limit || 500, 0, { s: since || 0 });
  var changes = [], cursor = since || 0;
  for (var i = 0; i < recs.length; i++) {
    var r = recs[i];
    cursor = r.get("server_seq");
    changes.push({
      server_seq: cursor, entity: r.get("entity"), entity_id: r.get("entity_id"),
      op_id: r.get("op_id"), actor_id: r.get("actor_id"),
      changed_fields: jsonField(r, "changed_fields", {}),
      // Delta: full snapshot only on create (rev 1); updates carry changed fields only.
      snapshot: (r.get("rev_after") || 0) <= 1 ? jsonField(r, "snapshot", null) : null,
      rev_after: r.get("rev_after"), deleted_after: !!r.get("deleted_after"),
      created_at: r.get("created_at"),
    });
  }
  return { changes: changes, cursor: cursor };
}
function epochOf(app) {
  var recs = app.findRecordsByFilter("ut_sync_state", "", "", 1, 0);
  return recs.length ? (recs[0].get("sync_epoch") || 1) : 1;
}
function broadcast(seq) {
  // After commit only. SSE handlers poll change log; store wakes them via shared store.
  try { $app.store().set("ut_last_seq", seq); } catch (_) {}
  try {
    var broker = $app.subscriptionsBroker();
    var clients = broker.clients();
    var msg = new SubscriptionMessage({ name: "upscale/sync", data: JSON.stringify({ server_seq: seq }) });
    for (var id in clients) { try { clients[id].send(msg); } catch (_) {} }
  } catch (_) {}
}

function handleSync(e) {
  var actor = actorFrom(e);
  if (!actor) return e.json(401, { error: "unauthorized" });
  var body = {};
  try { body = e.requestInfo().body || {}; } catch (_) {}
  var ops = body.ops || [];
  var maxBatch = actor.kind === "agent" ? 50 : 100;
  if (ops.length > maxBatch) return e.json(400, { error: "batch too large" });
  var deletes = 0;
  for (var i = 0; i < ops.length; i++) if (ops[i].kind === "delete") deletes++;
  if (actor.kind === "agent" && deletes > 10) return e.json(400, { error: "too many deletes in batch, needs confirmation" });
  var out = null, lastSeq = 0;
  $app.runInTransaction(function (tx) {
    var stateRec = getState(tx);
    var epoch = stateRec.get("sync_epoch") || 1;
    if (body.epoch !== undefined && body.epoch !== null && body.epoch !== epoch) {
      out = { error: "epoch_mismatch", epoch: epoch };
      return;
    }
    var acked = [], rejected = [];
    for (var j = 0; j < ops.length; j++) {
      var r = applyOp(tx, stateRec, actor, ops[j]);
      if (r.serverSeq && r.serverSeq > lastSeq) lastSeq = r.serverSeq;
      if (r.nextOccurrence && r.nextOccurrence.serverSeq > lastSeq) lastSeq = r.nextOccurrence.serverSeq;
      (r.result === "rejected" ? rejected : acked).push(r);
    }
    var pulled = pullChanges(tx, body.cursor || 0, 500);
    out = { epoch: epoch, acked: acked, rejected: rejected, changes: pulled.changes, cursor: pulled.cursor,
            server_cursor: (stateRec.get("next_server_seq") || 1) - 1 };
  });
  if (out && out.error) return e.json(409, out);
  if (lastSeq) broadcast(lastSeq); // SSE strictly after commit
  return e.json(200, out);
}
function handleChanges(e) {
  var actor = actorFrom(e);
  if (!actor) return e.json(401, { error: "unauthorized" });
  if (!hasScope(actor, "tasks:read") && !hasScope(actor, "lists:read")) return e.json(403, { error: "missing scope tasks:read" });
  var q = e.request.url.query();
  var epoch = epochOf($app);
  if (q.get("epoch") && +q.get("epoch") !== epoch) return e.json(409, { error: "epoch_mismatch", epoch: epoch });
  var pulled = pullChanges($app, +(q.get("since") || 0), 500);
  var st = $app.findRecordsByFilter("ut_sync_state", "", "", 1, 0);
  return e.json(200, { epoch: epoch, changes: pulled.changes, cursor: pulled.cursor,
                       server_cursor: st.length ? ((st[0].get("next_server_seq") || 1) - 1) : 0 });
}
function handleSnapshot(e) {
  var actor = actorFrom(e);
  if (!actor) return e.json(401, { error: "unauthorized" });
  if (!hasScope(actor, "tasks:read")) return e.json(403, { error: "missing scope tasks:read" });
  var tasks = $app.findRecordsByFilter("ut_tasks", "", "server_seq", 10000, 0)
    .map(function (r) { return recToObj("task", r); });
  var lists = $app.findRecordsByFilter("ut_lists", "", "server_seq", 1000, 0)
    .map(function (r) { return recToObj("list", r); });
  var pulled = pullChanges($app, 0, 1);
  var stateRecs = $app.findRecordsByFilter("ut_sync_state", "", "", 1, 0);
  var cursor = stateRecs.length ? ((stateRecs[0].get("next_server_seq") || 1) - 1) : 0;
  return e.json(200, { epoch: epochOf($app), cursor: cursor, tasks: tasks, lists: lists });
}
function handleTasks(e) {
  var actor = actorFrom(e);
  if (!actor) return e.json(401, { error: "unauthorized" });
  if (!hasScope(actor, "tasks:read")) return e.json(403, { error: "missing scope tasks:read" });
  var q = e.request.url.query();
  var recs = $app.findRecordsByFilter("ut_tasks", "", "sort_order,server_seq", 10000, 0);
  var needle = (q.get("q") || "").toLowerCase();
  var listId = q.get("list_id") || "";
  var includeDeleted = q.get("include_deleted") === "1" || q.get("include_deleted") === "true";
  var tasks = [];
  for (var i = 0; i < recs.length; i++) {
    var t = recToObj("task", recs[i]);
    if (!includeDeleted && t.deleted) continue;
    if (listId && t.list_id !== listId) continue;
    if (needle && ((t.title || "") + " " + (t.notes || "")).toLowerCase().indexOf(needle) < 0) continue;
    tasks.push(t);
  }
  return e.json(200, { tasks: tasks });
}
function handleLists(e) {
  var actor = actorFrom(e);
  if (!actor) return e.json(401, { error: "unauthorized" });
  if (!hasScope(actor, "lists:read") && !hasScope(actor, "tasks:read")) return e.json(403, { error: "missing scope lists:read" });
  var q = e.request.url.query();
  var includeDeleted = q.get("include_deleted") === "1" || q.get("include_deleted") === "true";
  var lists = $app.findRecordsByFilter("ut_lists", "", "sort_order,server_seq", 1000, 0)
    .map(function (r) { return recToObj("list", r); })
    .filter(function (l) { return includeDeleted || !l.deleted; });
  return e.json(200, { lists: lists });
}
function handleAgentOp(e) {
  // Single op or {ops:[...]} — same engine, same scopes. No bypass.
  return handleSync(e);
}
function handleEvents(e) {
  var actor = actorFrom(e);
  if (!actor) return e.json(401, { error: "unauthorized" });
  if (!hasScope(actor, "tasks:read")) return e.json(403, { error: "missing scope tasks:read" });
  var q = e.request.url.query();
  var since = +(q.get("since") || 0);
  var maxSeconds = Math.min(+(q.get("max_seconds") || 25), 120);
  e.response.header().set("Content-Type", "text/event-stream");
  e.response.header().set("Cache-Control", "no-cache");
  e.response.header().set("Connection", "keep-alive");
  e.response.header().set("X-Accel-Buffering", "no");
  e.response.writeHeader(200);
  function send(event, data) {
    e.response.write("event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n");
    if (e.response.flush) e.response.flush();
  }
  var msgSince = +(q.get("msg_since") || 0);
  send("ready", { epoch: epochOf($app), since: since, msg_since: msgSince, actor: actor.id });
  var waited = 0;
  while (waited < maxSeconds * 1000) {
    try {
      var mrecs = $app.findRecordsByFilter("ut_messages", "seq > {:s}", "seq", 100, 0, { s: msgSince });
      if (mrecs.length) {
        var msgs = mrecs.map(msgToObj); msgSince = msgs[msgs.length-1].seq;
        send("messages", { messages: msgs, cursor: msgSince });
        if (q.get("once") === "1" && q.get("msg_once") === "1") return;
      }
    } catch (_) {}
    var pulled = pullChanges($app, since, 500);
    if (pulled.changes.length) {
      send("changes", { changes: pulled.changes, cursor: pulled.cursor });
      since = pulled.cursor;
      // in test/short mode return after first batch if requested
      if (q.get("once") === "1") return;
    }
    sleep(250);
    waited += 250;
    if (waited % 5000 === 0) send("ping", { cursor: since });
  }
  send("timeout", { cursor: since });
}

// ===== Agent Room =====
function msgToObj(r){
  return {id:r.get("uuid"),op_id:r.get("op_id"),thread_id:r.get("thread_id"),
    sender:r.get("sender"),recipient:r.get("recipient"),body_md:r.get("body_md"),
    reply_to_uuid:r.get("reply_to_uuid")||null,seq:r.get("seq"),created_at:r.get("created_at"),
    claimed_by:r.get("claimed_by")||null,claimed_at:r.get("claimed_at")||null,
    processed_at:r.get("processed_at")||null,reply_uuid:r.get("reply_uuid")||null};
}
function findMsg(app,uuid){try{return app.findFirstRecordByFilter("ut_messages","uuid = {:u}",{u:uuid})}catch(_){return null}}
function handleMessagesGet(e){
  var actor=actorFrom(e); if(!actor)return e.json(401,{error:"unauthorized"});
  if(!hasScope(actor,"messages:read"))return e.json(403,{error:"missing scope messages:read"});
  var q=e.request.url.query(), since=+(q.get("since")||0), thread=q.get("thread_id")||"";
  var recs=$app.findRecordsByFilter("ut_messages","seq > {:s}","seq",500,0,{s:since});
  var out=[],cursor=since;
  for(var i=0;i<recs.length;i++){var m=msgToObj(recs[i]);cursor=m.seq;
    if(thread&&m.thread_id!==thread)continue;
    // visibility: participants or broadcast recipient "all"
    if(m.sender!==actor.id&&m.recipient!==actor.id&&m.recipient!=="all"&&actor.kind!=="device")continue;
    out.push(m);}
  return e.json(200,{messages:out,cursor:cursor});
}
function handleMessagesPost(e){
  var actor=actorFrom(e); if(!actor)return e.json(401,{error:"unauthorized"});
  if(!hasScope(actor,"messages:write"))return e.json(403,{error:"missing scope messages:write"});
  var body={}; try{body=e.requestInfo().body||{}}catch(_){}
  var opId=String(body.opId||body.op_id||""), thread=String(body.thread_id||"main"),
      recipient=String(body.recipient||""), text=String(body.body_md||body.body||"");
  if(!opId||!recipient||!text.trim())return e.json(400,{error:"opId, recipient, body_md required"});
  if(text.length>20000)return e.json(400,{error:"message too long"});
  if(recipient===actor.id)return e.json(400,{error:"recipient cannot be sender (loop guard)"});
  var out=null,status=201;
  $app.runInTransaction(function(tx){
    try{var prev=tx.findFirstRecordByFilter("ut_messages","op_id = {:o}",{o:opId});
      if(prev){out=msgToObj(prev);out.duplicate=true;status=200;return;}}catch(_){}
    var last=tx.findRecordsByFilter("ut_messages","","-seq",1,0);
    var seq=last.length?(last[0].get("seq")+1):1;
    var uuid=detId("upscale-message",opId);
    var r=new Record(tx.findCollectionByNameOrId("ut_messages"));
    r.set("uuid",uuid);r.set("op_id",opId);r.set("thread_id",thread);
    r.set("sender",actor.id);r.set("recipient",recipient);r.set("body_md",text);
    r.set("reply_to_uuid",body.reply_to_uuid||"");r.set("seq",seq);r.set("created_at",nowISO());
    tx.save(r); out=msgToObj(r);
  });
  try{$app.store().set("ut_last_msg_seq",out.seq)}catch(_){}
  return e.json(status,{message:out,cursor:out.seq});
}
function handleMessageClaim(e){
  var actor=actorFrom(e); if(!actor)return e.json(401,{error:"unauthorized"});
  if(!hasScope(actor,"messages:write"))return e.json(403,{error:"missing scope messages:write"});
  var uuid=e.request.pathValue("uuid"), out=null, status=200;
  $app.runInTransaction(function(tx){
    var r=findMsg(tx,uuid); if(!r){status=404;out={error:"not found"};return;}
    var m=msgToObj(r);
    if(m.sender===actor.id){status=403;out={error:"cannot claim own message (loop guard)"};return;}
    if(m.recipient!==actor.id&&m.recipient!=="all"){status=403;out={error:"not recipient"};return;}
    if(m.processed_at){status=409;out={error:"already processed",message:m};return;}
    var now=Date.now(), claimedAt=m.claimed_at?Date.parse(m.claimed_at):0;
    if(m.claimed_by&&m.claimed_by!==actor.id&&now-claimedAt<5*60*1000){
      status=409;out={error:"claimed by "+m.claimed_by,message:m};return;}
    r.set("claimed_by",actor.id);r.set("claimed_at",nowISO());tx.save(r);
    out={message:msgToObj(r),claimed:true};
  });
  return e.json(status,out);
}
function handleMessageProcessed(e){
  var actor=actorFrom(e); if(!actor)return e.json(401,{error:"unauthorized"});
  if(!hasScope(actor,"messages:write"))return e.json(403,{error:"missing scope messages:write"});
  var uuid=e.request.pathValue("uuid"), body={}; try{body=e.requestInfo().body||{}}catch(_){}
  var out=null,status=200;
  $app.runInTransaction(function(tx){
    var r=findMsg(tx,uuid); if(!r){status=404;out={error:"not found"};return;}
    var m=msgToObj(r);
    if(m.processed_at){out={message:m,duplicate:true};return;} // idempotent
    if(m.claimed_by&&m.claimed_by!==actor.id){status=409;out={error:"claimed by "+m.claimed_by};return;}
    r.set("processed_at",nowISO());r.set("reply_uuid",String(body.reply_uuid||""));tx.save(r);
    out={message:msgToObj(r)};
  });
  return e.json(status,out);
}

// ===== Pairing (7.0): PC creates one-time code, phone redeems, gets own token =====
var DEVICE_SCOPES=["tasks:read","tasks:create","tasks:update","tasks:complete","tasks:delete","tasks:restore","lists:read","lists:create","lists:update","messages:read","messages:write"];
function pairingCode(){try{return $security.randomStringWithAlphabet(8,"ABCDEFGHJKMNPQRSTUVWXYZ23456789")}catch(_){return $security.randomString(8).toUpperCase()}}
function handlePairingCreate(e){
  var actor=actorFrom(e); if(!actor)return e.json(401,{error:"unauthorized"});
  if(actor.kind!=="device")return e.json(403,{error:"only a connected device can pair a new device"});
  var code=pairingCode(), now=new Date(), exp=new Date(now.getTime()+10*60*1000);
  $app.runInTransaction(function(tx){
    var old=tx.findRecordsByFilter("ut_pairing_codes","created_by = {:a} && used_at = ''","",50,0,{a:actor.id});
    for(var i=0;i<old.length;i++){old[i].set("used_at",nowISO());old[i].set("used_by","invalidated");tx.save(old[i]);}
    var r=new Record(tx.findCollectionByNameOrId("ut_pairing_codes"));
    r.set("code_hash",$security.sha256(code));r.set("created_by",actor.id);
    r.set("expires_at",exp.toISOString());r.set("used_at","");r.set("used_by","");
    r.set("attempts",0);r.set("created_at",now.toISOString());tx.save(r);
  });
  return e.json(201,{code:code,expires_at:exp.toISOString(),
    pair_url:"https://tasks.upscalegroup.eu/app/index.html#pair="+code});
}
function handlePairingRedeem(e){
  var body={}; try{body=e.requestInfo().body||{}}catch(_){}
  var code=String(body.code||"").trim().toUpperCase().replace(/[^A-Z0-9]/g,"");
  var deviceName=String(body.device_name||"Κινητό").slice(0,60);
  if(code.length!==8)return e.json(400,{error:"invalid pairing code"});
  var out=null,status=200;
  $app.runInTransaction(function(tx){
    var rec=null;
    try{rec=tx.findFirstRecordByFilter("ut_pairing_codes","code_hash = {:h}",{h:$security.sha256(code)})}catch(_){}
    if(!rec||rec.get("used_at")||Date.parse(rec.get("expires_at"))<Date.now()){
      status=401;out={error:"pairing code expired or already used"};return;}
    var token=$security.randomString(48);
    var actorId="device-"+$security.randomStringWithAlphabet(10,"abcdefghijklmnopqrstuvwxyz0123456789");
    var a=new Record(tx.findCollectionByNameOrId("ut_actors"));
    a.set("actor_id",actorId);a.set("name",deviceName);a.set("kind","device");
    a.set("scopes",DEVICE_SCOPES);a.set("token_hash",$security.sha256(token));
    a.set("revoked_at","");a.set("max_deletes_per_day",100);a.set("last_seen_at",nowISO());
    tx.save(a);
    rec.set("used_at",nowISO());rec.set("used_by",actorId);tx.save(rec);
    out={url:"https://tasks.upscalegroup.eu",token:token,actor_id:actorId};
  });
  return e.json(status,out);
}

module.exports = {
  handleSync: handleSync, handleChanges: handleChanges, handleSnapshot: handleSnapshot,
  handleTasks: handleTasks, handleLists: handleLists, handleAgentOp: handleAgentOp,
  handleEvents: handleEvents, handleMessagesGet: handleMessagesGet,
  handleMessagesPost: handleMessagesPost, handleMessageClaim: handleMessageClaim,
  handleMessageProcessed: handleMessageProcessed,
  handlePairingCreate: handlePairingCreate, handlePairingRedeem: handlePairingRedeem, occurrenceId: occurrenceId, emailTaskId: emailTaskId,
};
