# Agent connection (Jessica / Kristi / Claudia / future)
1. Alexandros creates actor in staging/production admin, scopes minimal, token shown once, stored hashed (sha256) in ut_actors.
2. Agent stores token in its secure vault, never in git/chat.
3. Read: GET https://tasks.upscalegroup.eu/api/upscale/tasks?q=... with Authorization: Bearer <token>
4. Write: POST /api/upscale/sync with ops [{opId:uuid, entity:"task", entityId:uuid, baseRev, kind, fields:{only changed}}]
5. Delete is soft (tombstone), daily limit, mass delete needs Alexandros confirmation. Revoke by setting revoked_at.
No agent writes bypass the sync engine. No direct collection CRUD.
