#!/bin/sh
# Server-side staging install. Run ON the Hetzner host (via ssh), as a user
# with sudo. Expects pb_hooks/ and pb_migrations/ already uploaded to
# /opt/upscale-tasks-staging/. Never touches production /opt/upscale-tasks
# except reading (copying) its PocketBase binary.
#
# Why copy the binary: PocketBase loads pb_hooks/ and pb_migrations/ from
# beside the executable. Running the production binary from
# /opt/upscale-tasks would load production's folders (or none), not
# staging's, while /api/health would still return 200.
set -eu
REMOTE_DIR=/opt/upscale-tasks-staging
SERVICE=upscale-tasks-staging
PORT=8091

test -d "$REMOTE_DIR/pb_hooks"
test -d "$REMOTE_DIR/pb_migrations"
test -x /opt/upscale-tasks/pocketbase

sudo systemctl stop "$SERVICE" 2>/dev/null || true
if [ -d "$REMOTE_DIR/pb_data" ]; then
  sudo mkdir -p "$REMOTE_DIR/backups"
  sudo cp -a "$REMOTE_DIR/pb_data" "$REMOTE_DIR/backups/pre-deploy-$(date +%Y%m%d-%H%M%S)"
fi
sudo mkdir -p "$REMOTE_DIR/pb_data"
sudo cp /opt/upscale-tasks/pocketbase "$REMOTE_DIR/pocketbase"
sudo chown -R upscale-tasks:upscale-tasks "$REMOTE_DIR"
sudo chmod +x "$REMOTE_DIR/pocketbase"

printf '[Unit]\nDescription=UpScale Tasks staging\nAfter=network.target\n[Service]\nUser=upscale-tasks\nWorkingDirectory=%s\nExecStart=%s/pocketbase serve --http=127.0.0.1:%s --dir=%s/pb_data\nRestart=on-failure\n[Install]\nWantedBy=multi-user.target\n' \
  "$REMOTE_DIR" "$REMOTE_DIR" "$PORT" "$REMOTE_DIR" \
  | sudo tee "/etc/systemd/system/$SERVICE.service" >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable "$SERVICE" >/dev/null
sudo systemctl restart "$SERVICE"

i=0
while [ $i -lt 50 ]; do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then break; fi
  i=$((i+1)); sleep 0.2
done
curl -fsS "http://127.0.0.1:$PORT/api/health"; echo
# Health alone does not prove hooks loaded. Unauthenticated tasks must be
# 401 from our hook; 404 means pb_hooks was not loaded.
CODE=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/upscale/tasks")
echo "unauthenticated /api/upscale/tasks -> $CODE (expect 401)"
[ "$CODE" = "401" ]
echo "staging-ok 127.0.0.1:$PORT production untouched"
