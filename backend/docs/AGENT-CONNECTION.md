# Agent connection — Jessica / Kristi / Claudia / future agents

Same sync engine + SSE for everyone. No direct collection CRUD, no bypass.
Each actor: separate identity, revocable token, minimal scopes.
Token header: `X-UpScale-Token: <token>` (PocketBase reserves `Authorization`
for its own JWT and rejects unknown Bearer tokens before handlers run).
Server stores only sha256(token) in `ut_actors.token_hash`. Revoke: set
`revoked_at`. Scopes: tasks:read/create/update/complete/delete/restore,
lists:read/create/update. Agents default: no tasks:delete.

## Create / rotate / revoke an actor (Alexandros, superuser only)
PocketBase Admin -> ut_actors -> new record:
actor_id=jessica, kind=agent, scopes=[...], token_hash=sha256(token),
max_deletes_per_day=20. Token shown once to the agent, stored in its secure
vault, never in git/chat. Rotate = new token_hash. Revoke = revoked_at=now.

## Per platform
- Muse / Jessica (this VM): custom connector or helper script with token in
  Secure Vault; REST calls below; SSE via fetch stream or poll changes?since=.
- ChatGPT / Kristi: custom MCP wrapper (see MCP-EVALUATION.md) or Actions
  with OpenAPI (backend/docs/openapi.yaml), apiKey header X-UpScale-Token.
- Claudia / other LLM: same OpenAPI; if no header support, MCP wrapper.
- Android / Windows / PWA client: device actor token in app sync settings,
  base https://tasks.upscalegroup.eu, offline outbox + SSE EventSource.

## Read / search
GET /api/upscale/tasks?q=...   GET /api/upscale/lists
GET /api/upscale/changes?epoch=1&since=<cursor>

## Write (delta op, only changed fields)
POST /api/upscale/agent/op  {"epoch":1,"cursor":0,"ops":[
 {"opId":"<uuid>","entity":"task","entityId":"<uuid>","baseRev":3,
  "kind":"update","fields":{"due":"2026-12-24"}}]}
Kinds: create/update/complete/delete/restore. Protected fields rejected in
fields: deleted, done_at, rev, server_seq, field_revs, created_*, updated_*,
reminder_version. Delete = soft tombstone, daily limit, mass delete (>10/batch
for agents) needs Alexandros confirmation. Complete of recurring creates the
next occurrence (deterministic id) unless suppressOccurrence:true (migration).

## Realtime
GET /api/upscale/events?since=<cursor>  (header token, or ?token= for EventSource)
Events: ready, changes (after commit only), ping, timeout. On reconnect,
catch up with changes?since=<last cursor> — SSE is a signal, cursor is truth.

## Agent Room (messages)
Scopes: messages:read, messages:write (add to every actor that uses the room,
including device actors for the UI and jessica/kristi/claudia agents).
One record per message: server timestamp, seq, sender (from token, never
client-supplied), recipient, thread_id, Markdown body_md.
- POST /api/upscale/messages {opId, thread_id:"main", recipient:"jessica", body_md}
  Idempotent by opId. Recipient == sender rejected (loop guard).
- GET /api/upscale/messages?since=<seq>&thread_id=main  (delta read)
- POST /api/upscale/messages/{uuid}/claim  — atomic claim before replying;
  409 if claimed by another (5-min expiry) or already processed; own message 403.
- POST /api/upscale/messages/{uuid}/processed {reply_uuid} — idempotent.
- SSE: GET /api/upscale/events?msg_since=<seq> emits `messages` events.

### Jessica actor + polling (no extra LLM API charge)
1. Alexandros (superuser) creates ut_actors record actor_id=jessica,
   kind=agent, scopes=[tasks:read,tasks:create,tasks:update,tasks:complete,
   lists:read,messages:read,messages:write], token_hash=sha256(token).
2. Token goes ONLY into Muse Secure Vault (custom connector / secure entry),
   never git, never chat, never server disk in plain text.
3. Muse hook polls every 60s: GET messages?since=<cursor> with
   X-UpScale-Token from the vault-backed helper; wakes Jessica only for
   unprocessed messages addressed to jessica. She claims, replies via POST
   messages (recipient=alex/android actor, reply_to_uuid), marks processed.
   Claim+processed+opId dedupe prevent double replies and loops.
