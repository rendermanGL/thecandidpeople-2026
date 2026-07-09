#!/bin/bash
# Backup the database + uploaded blog images. Run daily (cron or by hand).
# Usage: bash scripts/backup.sh [backup-dir]   (default: ../backups next to the website folder)
set -e
cd "$(dirname "$0")/.."
DEST="${1:-../backups}"
STAMP=$(date +%Y%m%d-%H%M%S)
mkdir -p "$DEST"

# Safe SQLite backup (works while the server is running)
if [ -f data/site.db ]; then
  sqlite3 data/site.db ".backup '$DEST/site-$STAMP.db'" 2>/dev/null \
    || cp data/site.db "$DEST/site-$STAMP.db"
fi

# Blog-editor uploads
if [ -d public/images/uploads ]; then
  tar -czf "$DEST/uploads-$STAMP.tar.gz" -C public/images uploads
fi

# Keep the newest 14 of each
ls -t "$DEST"/site-*.db 2>/dev/null | tail -n +15 | xargs rm -f 2>/dev/null || true
ls -t "$DEST"/uploads-*.tar.gz 2>/dev/null | tail -n +15 | xargs rm -f 2>/dev/null || true

echo "Backup written to $DEST (site-$STAMP.db)"
