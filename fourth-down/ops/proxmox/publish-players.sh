#!/bin/sh
set -eu
for source in /var/lib/fourth-down-players/players-*.json; do
 target=/srv/pulse-cfbd-read/$(basename "$source")
 install -m 0640 -o root -g pulse-cfbd-read "$source" "${target}.new"
 mv "${target}.new" "$target"
done
