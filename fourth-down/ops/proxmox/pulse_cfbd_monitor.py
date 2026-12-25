#!/usr/bin/env python3
"""Hourly CT260 health check. Local metadata only: no provider or network calls.

Prints one line per new failure or recovery; an unchanged state prints nothing.
--dry-run prints the current observations and writes no state.
"""
import argparse
from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import time

HOUR = 3600
TIMERS = ('pulse-cfbd.timer', 'pulse-cfbd-backup.timer')
JOBS = ('pulse-cfbd.service', 'pulse-cfbd-backup.service', 'pulse-cfbd-stage.service')
READER = 'pulse-cfbd-read.service'
TEAM = '2633'
# Daily collection on a four-hour timer can be 28 hours apart when healthy.
COLLECT_AGE = 30 * HOUR
BACKUP_AGE = 26 * HOUR
STAGE_GRACE = HOUR
# Same limits as reserve() in scripts/pulse_cfbd_schedule.py.
FLOOR = 100
MONTHLY = 250


def unit(name):
    try:
        run = subprocess.run(['systemctl', 'show', name, '-pLoadState', '-pActiveState', '-pResult'],
                             capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if run.returncode:
        return None
    return dict(line.split('=', 1) for line in run.stdout.splitlines() if '=' in line)


def evaluate(database, backups, views, now, show=unit):
    """Return (failing codes, codes that could not be judged, observations)."""
    failing, unknown, seen = set(), set(), {}

    for name in TIMERS + JOBS + (READER,):
        state, code = show(name), 'unit:' + name
        if state is None:
            unknown.add(code)
            failing.add('inspect:systemd')
            continue
        active = state.get('ActiveState')
        ok = state.get('LoadState') == 'loaded' and active != 'failed'
        if name in JOBS:
            ok = ok and state.get('Result') == 'success'
        else:
            ok = ok and active == 'active'
        if not ok:
            failing.add(code)

    published = None
    try:
        doc = json.loads((views / (TEAM + '.json')).read_text())
        transfers = doc['datasets']['transfers']
        published = (int(transfers['year']), int(transfers['observedAt']))
        seen['published_transfers'] = dict(year=published[0], observedAt=published[1])
    except (OSError, ValueError, KeyError, TypeError):
        failing.add('publication:unreadable')
        unknown.add('publication:behind')

    try:
        with closing(sqlite3.connect(database.resolve().as_uri() + '?mode=ro', uri=True, timeout=5)) as db:
            portal = dict(db.execute("SELECT scope,checked FROM cf_checks WHERE scope LIKE '____/player/portal'"))
            sampled, remaining, cooldown = db.execute(
                'SELECT sampled,remaining,cooldown FROM cf_quota WHERE slot=1').fetchone()
            since = db.execute('SELECT COUNT(*) FROM cf_calls WHERE at>=?', (sampled,)).fetchone()[0]
            month = db.execute('SELECT COUNT(*) FROM cf_calls WHERE at>=?', (now - 31 * 24 * HOUR,)).fetchone()[0]
            source = None
            if published:
                source = db.execute('SELECT observed FROM cf_seen WHERE scope=? AND team=?',
                                    (f'{published[0]}/player/portal', TEAM)).fetchone()
        seen['portal_checks'] = portal
        seen['quota'] = dict(sampled=sampled, remaining=remaining, cooldown=cooldown,
                             attempts_since_sample=since, attempts_31d=month)
        if not portal or now - max(portal.values()) > COLLECT_AGE:
            failing.add('collection:stale')
        if now - sampled > COLLECT_AGE:
            failing.add('quota:stale')
        if remaining - since <= FLOOR:
            failing.add('quota:floor')
        if cooldown > now:
            failing.add('quota:cooldown')
        if month >= MONTHLY:
            failing.add('quota:monthly-budget')
        if published:
            if not source:
                failing.add('publication:behind')
            elif source[0] > published[1] and now - source[0] > STAGE_GRACE:
                failing.add('publication:behind')
    except (sqlite3.Error, TypeError, ValueError):
        failing.add('inspect:database')
        unknown.update(('collection:stale', 'quota:stale', 'quota:floor', 'quota:cooldown',
                        'quota:monthly-budget', 'publication:behind'))

    try:
        # Completed backups are renamed into place; *.pending files never match.
        newest = max(backups.glob('worker-*.sqlite'), key=lambda p: p.stat().st_mtime, default=None)
        if newest is None:
            failing.add('backup:missing')
        else:
            age = now - int(newest.stat().st_mtime)
            seen['backup'] = dict(file=newest.name, bytes=newest.stat().st_size, age=age)
            if age > BACKUP_AGE:
                failing.add('backup:stale')
            try:
                uri = newest.resolve().as_uri() + '?mode=ro&immutable=1'
                with closing(sqlite3.connect(uri, uri=True)) as copy:
                    if copy.execute('PRAGMA quick_check').fetchall() != [('ok',)]:
                        failing.add('backup:corrupt')
            except sqlite3.Error:
                failing.add('backup:corrupt')
    except OSError:
        failing.add('inspect:backups')
        unknown.update(('backup:missing', 'backup:stale', 'backup:corrupt'))

    return failing, unknown, seen


def transition(previous, failing, unknown, now):
    """Open each failure once; close it only when it was actually judged healthy."""
    current = {code: previous.get(code, now) for code in failing}
    current.update({code: since for code, since in previous.items() if code in unknown})
    events = [f'FAIL {code}' for code in sorted(set(current) - set(previous))]
    events += [f'RECOVERED {code} after {(now - previous[code]) // 60}m'
               for code in sorted(set(previous) - set(current))]
    return current, events


def load(path):
    try:
        data = json.loads(path.read_text())['open']
        return {str(code): int(since) for code, since in data.items()}
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return {}  # A lost or damaged state repeats open alerts rather than hiding them.


def run(state, failing, unknown, now, emit=print):
    current, events = transition(load(state), failing, unknown, now)
    # Emit before saving: a crash repeats an alert instead of dropping it.
    for event in events:
        emit(event, flush=True)
    pending = state.with_suffix('.pending')
    pending.write_text(json.dumps({'checked': now, 'open': current}, sort_keys=True))
    os.replace(pending, state)
    return events


def report(state, failing, seen, now):
    """Daily plain-text summary. Reads alert state; never changes it."""
    since = load(state)
    quota, backup = seen.get('quota', {}), seen.get('backup', {})
    checked = max(seen.get('portal_checks', {}).values(), default=None)
    age = lambda at: 'unknown' if at is None else f'{(now - at) // HOUR}h ago'
    return '\n'.join((
        'CFBD daily report: ' + (f'{len(failing)} failing' if failing else 'healthy'),
        *(f'- {code}' + (f' (open {age(since[code])})' if code in since else ' (new)') for code in sorted(failing)),
        f'Transfers last checked: {age(checked)}',
        f"Quota: {quota.get('remaining', 'unknown')} remaining, sampled {age(quota.get('sampled'))}",
        f"Latest backup: {backup.get('file', 'unknown')}",
    ))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--database', type=Path, default=Path('/var/lib/pulse-cfbd/worker.sqlite'))
    parser.add_argument('--backups', type=Path, default=Path('/var/lib/pulse-cfbd/backups'))
    parser.add_argument('--views', type=Path, default=Path('/srv/pulse-cfbd-read'))
    parser.add_argument('--state', type=Path, default=Path('/var/lib/pulse-cfbd-monitor/alerts.json'))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--dry-run', action='store_true')
    mode.add_argument('--report', action='store_true')
    args = parser.parse_args(argv)
    now = int(time.time())
    failing, unknown, seen = evaluate(args.database, args.backups, args.views, now)
    if args.dry_run:
        print(json.dumps(dict(checked=now, failing=sorted(failing), unknown=sorted(unknown), **seen), sort_keys=True))
    elif args.report:
        print(report(args.state, failing, seen, now))
    else:
        run(args.state, failing, unknown, now)


if __name__ == '__main__':
    main()
