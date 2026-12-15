import datetime as dt
import fcntl
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest
from urllib.error import HTTPError

spec=importlib.util.spec_from_file_location('odds_evening',Path(__file__).with_name('odds-evening.py'))
worker=importlib.util.module_from_spec(spec);spec.loader.exec_module(worker)

class Tests(unittest.TestCase):
    def test_one_attempt_per_day_across_restart(self):
        with tempfile.TemporaryDirectory() as tmp:
            state=Path(tmp); key=state/'key'; key.write_text('synthetic-token-for-tests\n')
            class Mock:
                calls=0
                def open(self, req, timeout):
                    self.calls+=1
                    assert req.full_url==worker.URL and timeout==35
                    assert req.get_header('Authorization')=='Bearer synthetic-token-for-tests'
                    return io.BytesIO(b'{"code":"cache-reused"}')
            op=Mock(); now=dt.datetime(2026,12,18,23,1,tzinfo=dt.timezone.utc)
            self.assertEqual(worker.run(now.replace(hour=14),state,key,op),('outside-window',0))
            self.assertEqual(worker.run(now.replace(minute=15),state,key,op),('outside-window',0))
            self.assertEqual(worker.run(now,state,key,op),('cache-reused',0))
            self.assertEqual(worker.run(now,state,key,op),('already-attempted-or-state-invalid',0))
            self.assertEqual(op.calls,1)
            self.assertEqual(worker.run(now+dt.timedelta(days=1),state,key,op),('cache-reused',0))

    def test_ambiguous_or_redirect_error_never_replays(self):
        for status in (302,503):
            with self.subTest(status=status), tempfile.TemporaryDirectory() as tmp:
                state=Path(tmp); key=state/'key';key.write_text('synthetic-token-for-tests')
                class Mock:
                    calls=0
                    def open(self, req, timeout):
                        self.calls+=1
                        raise HTTPError(req.full_url,status,'ignored',{},None)
                op=Mock(); now=dt.datetime(2026,12,18,23,0,tzinfo=dt.timezone.utc)
                self.assertEqual(worker.run(now,state,key,op),(f'http-{status}',1))
                self.assertEqual(worker.run(now,state,key,op),('already-attempted-or-state-invalid',0))
                self.assertEqual(op.calls,1)
        self.assertIsNone(worker.NoRedirect().redirect_request(None,None,302,None,None,'https://other.invalid'))

    def test_held_process_lock_blocks_network(self):
        with tempfile.TemporaryDirectory() as tmp:
            state=Path(tmp); key=state/'key';key.write_text('synthetic-token-for-tests')
            with (state/'capture.lock').open('a') as lock:
                fcntl.flock(lock,fcntl.LOCK_EX)
                now=dt.datetime(2026,12,18,23,0,tzinfo=dt.timezone.utc)
                self.assertEqual(worker.run(now,state,key,None),('already-running',0))
                self.assertFalse((state/'last-attempt').exists())

if __name__=='__main__': unittest.main()
