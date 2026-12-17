#!/bin/sh
# One-command staging deploy via SSH. Never touches production pb_data.
# PocketBase 0.43.1: pb_hooks/ and pb_migrations/ live beside pb_data/ (no CLI flags).
# Usage: deploy.sh [host]   default tasks.upscalegroup.eu
set -eu
HOST="${1:-tasks.upscalegroup.eu}"
REMOTE_DIR=/opt/upscale-tasks-staging
SERVICE=upscale-tasks-staging
PORT=8091
echo "preflight: ssh $HOST"
ssh "$HOST" "set -eu; test -x /opt/upscale-tasks/pocketbase || command -v pocketbase; df -h /opt | tail -1; systemctl is-active upscale-tasks || true"
echo "backup production (read-only snapshot, no modification)"
ssh "$HOST" "mkdir -p $REMOTE_DIR/backups && cp -a /opt/upscale-tasks/pb_data $REMOTE_DIR/backups/pre-deploy-\$(date +%Y%m%d-%H%M%S) 2>/dev/null || true"
echo "upload backend (no secrets, no data)"
rsync -az --delete backend/pb_hooks backend/pb_migrations "$HOST:$REMOTE_DIR/"
echo "install staging service on port $PORT (separate dir/service/db)"
ssh "$HOST" "set -eu; mkdir -p $REMOTE_DIR/pb_data; \
  printf '[Unit]\nDescription=UpScale Tasks staging\nAfter=network.target\n[Service]\nUser=upscale-tasks\nWorkingDirectory=$REMOTE_DIR\nExecStart=/opt/upscale-tasks/pocketbase serve --http=127.0.0.1:$PORT --dir=$REMOTE_DIR/pb_data\nRestart=on-failure\n[Install]\nWantedBy=multi-user.target\n' | sudo tee /etc/systemd/system/$SERVICE.service >/dev/null; \
  sudo systemctl daemon-reload; sudo systemctl enable --now $SERVICE; sleep 2; \
  curl -fsS http://127.0.0.1:$PORT/api/health; echo; echo staging-ok"
echo "health ok. Production untouched. Rollback: backend/scripts/rollback.sh $HOST"
