#!/bin/sh
# Consistent daily backup, keep 30, external copy to personal PC via SSH/SCP. No Drive/Rclone.
set -eu
DIR="${1:-/opt/upscale-tasks}"
OUT="$DIR/backups"; mkdir -p "$OUT"
STAMP=$(date +%Y%m%d-%H%M%S)
python3 - "$DIR/pb_data/data.db" "$OUT/data-$STAMP.db" <<'PYEOF'
import sqlite3,sys
src=sqlite3.connect("file:%s?mode=ro"%sys.argv[1],uri=True)
dst=sqlite3.connect(sys.argv[2]); src.backup(dst); dst.close(); src.close()
PYEOF
tar -czf "$OUT/pb_data-$STAMP.tgz" -C "$DIR" pb_data
ls -1t "$OUT"/pb_data-*.tgz | tail -n +31 | xargs -r rm -f
echo "backup ok $STAMP"
echo "pull to Windows PC: scp user@tasks.upscalegroup.eu:$OUT/pb_data-$STAMP.tgz %USERPROFILE%\\Backups\\"
