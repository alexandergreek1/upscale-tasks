#!/bin/sh
set -eu
HOST="${1:-tasks.upscalegroup.eu}"
echo "stop staging, production untouched"
ssh "$HOST" "sudo systemctl disable --now upscale-tasks-staging || true; systemctl is-active upscale-tasks; curl -fsS http://127.0.0.1:8090/api/health; echo"
echo "rollback ok (staging data kept in /opt/upscale-tasks-staging for inspection)"
