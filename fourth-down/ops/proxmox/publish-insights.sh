#!/bin/sh
set -eu
for pair in power:power-rankings heisman:heisman-race; do
 kind=${pair%%:*}
 filename=${pair#*:}
 source=/var/lib/fourth-down-insights/work/app/data/${filename}-2026.json
 target=/srv/pulse-cfbd-read/insights-${kind}.json
 install -m 0640 -o root -g pulse-cfbd-read "$source" "${target}.new"
 mv "${target}.new" "$target"
done
