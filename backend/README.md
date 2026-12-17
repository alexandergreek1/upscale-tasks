# UpScale Tasks 6.0 backend
PocketBase 0.43.1 on Hetzner, https://tasks.upscalegroup.eu. PWA stays GitHub Pages; server hosts backend + private data only.
- pb_hooks/ sync engine + endpoints (delta push/pull, opId idempotency, server_seq, field merge, tombstones, epoch, agent scopes)
- pb_migrations/ schema, API rules closed, no manual collections
- tests/ `node backend/tests/test-sync-6.js`, perf `node backend/tests/perf.js`
- scripts/deploy.sh one-command staging via SSH (separate service/dir/port/db, production untouched)
- scripts/rollback.sh, scripts/backup.sh (daily, keep 30, SCP to PC, no Drive/Rclone)
- docs/openapi.yaml, docs/AGENT-CONNECTION.md, docs/MCP-EVALUATION.md, docs/MIGRATION-ROLLBACK.md
- SPEC.md full protocol specification
No secrets or real data in git. No production cutover without explicit approval.
Staging install (one command, from repo root):

```sh
./backend/scripts/deploy.sh tasks.upscalegroup.eu
```
