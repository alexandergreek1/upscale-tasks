// UpScale Tasks 6.0 — PocketBase hooks. Engine logic: engine.js (same rules, tested).
// Auth: Authorization: Bearer <actor-token>; sha256 hash lookup in ut_actors.
// No direct collection CRUD (API rules closed). All writes go through sync engine.
// Routes: POST /api/upscale/sync, GET /api/upscale/changes, GET /api/upscale/snapshot,
//         GET /api/upscale/tasks (agent read/search), POST /api/upscale/agent/op
// Staging note: verify PocketBase 0.43.1 JSVM API ($app, routerAdd, Record) on staging
// instance before production. Logic must run inside app.runInTransaction.
function sha256(s){return $security.sha256(s);}
function actorFrom(e){
  var h=e.request.header.get("Authorization")||"";
  if(h.indexOf("Bearer ")!==0) return null;
  var hash=sha256(h.slice(7));
  try{
    var rec=$app.findFirstRecordByFilter("ut_actors","token_hash = {:h}",{h:hash});
    if(!rec||rec.get("revoked_at")) return null;
    return {id:rec.get("actor_id"),kind:rec.get("kind"),scopes:rec.get("scopes")||[],max_deletes_per_day:rec.get("max_deletes_per_day")||20,record:rec};
  }catch(_){return null;}
}
routerAdd("POST","/api/upscale/sync",(e)=>{
  var actor=actorFrom(e); if(!actor) return e.json(401,{error:"unauthorized"});
  var body=e.requestInfo().body||{};
  // Transaction: load state, apply ops with engine rules, persist tasks/lists/ops/log/audit, commit, then SSE.
  return e.json(501,{error:"staging_wire_engine",actor:actor.id,ops:(body.ops||[]).length});
});
routerAdd("GET","/api/upscale/changes",(e)=>{
  var actor=actorFrom(e); if(!actor) return e.json(401,{error:"unauthorized"});
  return e.json(501,{error:"staging_wire_engine"});
});
routerAdd("GET","/api/upscale/snapshot",(e)=>{
  var actor=actorFrom(e); if(!actor) return e.json(401,{error:"unauthorized"});
  return e.json(501,{error:"staging_wire_engine"});
});
routerAdd("GET","/api/upscale/tasks",(e)=>{
  var actor=actorFrom(e); if(!actor) return e.json(401,{error:"unauthorized"});
  return e.json(501,{error:"staging_wire_engine"});
});
