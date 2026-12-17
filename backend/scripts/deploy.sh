#!/bin/sh
# One-command staging deploy via SSH (Linux/macOS). Windows: deploy.ps1.
# Never touches production pb_data, service, or GitHub Pages.
# Usage: deploy.sh [host]   default tasks.upscalegroup.eu
set -eu
HOST="${1:-tasks.upscalegroup.eu}"
REMOTE_DIR=/opt/upscale-tasks-staging
echo "preflight: ssh $HOST"
ssh "$HOST" "set -eu; test -x /opt/upscale-tasks/pocketbase; df -h /opt | tail -1; systemctl is-active upscale-tasks || true; sudo mkdir -p $REMOTE_DIR; sudo chown \$(id -un) $REMOTE_DIR"
echo "upload backend (no secrets, no data, synthetic staging only)"
rsync -az --delete backend/pb_hooks backend/pb_migrations "$HOST:$REMOTE_DIR/"
scp backend/scripts/install-staging.sh "$HOST:$REMOTE_DIR/install-staging.sh"
ssh "$HOST" "sh $REMOTE_DIR/install-staging.sh"
echo "Rollback: backend/scripts/rollback.sh $HOST"
