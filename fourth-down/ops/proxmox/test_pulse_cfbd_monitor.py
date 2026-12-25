from contextlib import closing
import io
import json
import os
from pathlib import Path
import socket
import sqlite3
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[1] / 'scripts')]
import backup
import pulse_cfbd_monitor as monitor
import pulse_cfbd_schedule as engine

NOW = 1_798_000_000


def healthy(name):
    return dict(LoadState='loaded', Result='success',
                ActiveState='inactive' if name in monitor.JOBS else 'active')


class Monitor(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.database = self.root / 'worker.sqlite'
        self.backups, self.views = self.root / 'backups', self.root / 'views'
        self.state = self.root / 'alerts.json'
        with closing(sqlite3.connect(self.database)) as db:
            db.execute('PRAGMA journal_mode=WAL')
            engine.initialize(db)
            rows = engine.project('/player/portal', [dict(season=2026, firstName='A', lastName='B',
                origin='Georgia', destination='Tennessee')], {'tennessee': '2633', 'georgia': '61'}, 2026)
            engine.publish(db, '2026/player/portal', '/player/portal', rows, NOW - 600, 'CollegeFootballData API')
            with db:
                db.execute('UPDATE cf_quota SET sampled=?,remaining=993,cooldown=0', (NOW - 600,))
            engine.export_team_views(db, self.views, 2026, 2027)
        with redirect_stdout(io.StringIO()):
            backup.backup(self.database, self.backups)
        for file in self.backups.iterdir():
            os.utime(file, (NOW - 600, NOW - 600))

    def check(self, now=NOW, show=healthy):
        return monitor.evaluate(self.database, self.backups, self.views, now, show)

    def sql(self, statement, args=()):
        with closing(sqlite3.connect(self.database)) as db, db:
            db.execute(statement, args)

    def hourly(self, now, show=healthy):
        failing, unknown, _ = self.check(now, show)
        return monitor.run(self.state, failing, unknown, now, emit=lambda *_, **__: None)

    def test_healthy_is_silent_and_uses_no_network(self):
        with patch.object(socket, 'socket', side_effect=AssertionError('network')):
            failing, unknown, seen = self.check()
        self.assertEqual((failing, unknown), (set(), set()))
        self.assertEqual(seen['quota']['remaining'], 993)
        self.assertEqual(self.hourly(NOW), [])

    def test_failure_once_then_recovery_once_across_restarts(self):
        self.sql('UPDATE cf_quota SET cooldown=?', (NOW + 86400,))
        self.assertEqual(self.hourly(NOW), ['FAIL quota:cooldown'])
        self.assertEqual(self.hourly(NOW + 3600), [])
        self.sql('UPDATE cf_quota SET cooldown=0')
        self.assertEqual(self.hourly(NOW + 7200), ['RECOVERED quota:cooldown after 120m'])
        self.assertEqual(self.hourly(NOW + 10800), [])

    def test_unreadable_database_does_not_report_recovery(self):
        self.sql('UPDATE cf_quota SET remaining=100')
        self.assertEqual(self.hourly(NOW), ['FAIL quota:floor'])
        hidden = self.database.rename(self.root / 'away')
        self.assertEqual(self.hourly(NOW + 60), ['FAIL inspect:database'])
        self.assertFalse(self.database.exists())
        hidden.rename(self.database)
        self.assertEqual(self.hourly(NOW + 120), ['RECOVERED inspect:database after 1m'])

    def test_unit_failures_and_unavailable_systemd(self):
        def broken(name):
            state = healthy(name)
            if name == 'pulse-cfbd.service':
                state.update(ActiveState='failed', Result='exit-code')
            if name == 'pulse-cfbd-backup.timer':
                state['ActiveState'] = 'inactive'
            return state
        self.assertEqual(self.hourly(NOW, broken),
                         ['FAIL unit:pulse-cfbd-backup.timer', 'FAIL unit:pulse-cfbd.service'])
        self.assertEqual(self.hourly(NOW + 60, lambda _: None), ['FAIL inspect:systemd'])

    def test_stale_collection_and_backup(self):
        failing = self.check(NOW + 31 * 3600)[0]
        self.assertEqual(failing, {'collection:stale', 'quota:stale', 'backup:stale'})

    def test_missing_and_corrupt_backup(self):
        file = next(self.backups.glob('worker-*.sqlite'))
        file.write_bytes(b'not a database' * 100)
        os.utime(file, (NOW, NOW))
        self.assertEqual(self.check()[0], {'backup:corrupt'})
        file.unlink()
        self.assertEqual(self.check()[0], {'backup:missing'})

    def test_publication_lag_and_loss(self):
        self.sql('UPDATE cf_seen SET observed=?', (NOW - 300,))
        self.assertEqual(self.check()[0], set())  # within staging grace
        self.assertEqual(self.check(NOW + 3600)[0], {'publication:behind'})
        (self.views / '2633.json').unlink()
        failing, unknown, _ = self.check()
        self.assertEqual((failing, unknown), ({'publication:unreadable'}, {'publication:behind'}))

    def test_damaged_state_repeats_instead_of_hiding(self):
        self.sql('UPDATE cf_quota SET remaining=0')
        self.hourly(NOW)
        self.state.write_text('{')
        self.assertEqual(self.hourly(NOW + 60), ['FAIL quota:floor'])

    def test_dry_run_writes_no_state(self):
        output = io.StringIO()
        with redirect_stdout(output), patch.object(monitor, 'unit', healthy):
            monitor.main(['--dry-run', '--database', str(self.database), '--backups', str(self.backups),
                          '--views', str(self.views), '--state', str(self.state)])
        self.assertIn('failing', json.loads(output.getvalue()))
        self.assertFalse(self.state.exists())

    def test_daily_report_leaves_alert_state_alone(self):
        self.sql('UPDATE cf_quota SET remaining=0')
        self.hourly(NOW)
        before = self.state.read_bytes()
        failing, _, seen = self.check(NOW + 7200)
        text = monitor.report(self.state, failing, seen, NOW + 7200)
        self.assertIn('- quota:floor (open 2h ago)', text)
        self.assertIn('Quota: 0 remaining', text)
        self.assertEqual(self.state.read_bytes(), before)


if __name__ == '__main__':
    unittest.main()
