"""Offline worker -> sealed stage -> authenticated loopback, no external requests."""
from pathlib import Path
from types import SimpleNamespace
import http.client
import json
import os
import sqlite3
import sys
import tempfile
import threading
import unittest

root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root/'ops/proxmox'), str(root/'scripts')]
import pulse_cfbd_schedule as scheduler
import team_views_http as reader
from stage_team_views import stage


class PortalPublication(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.args = SimpleNamespace(source=Path(tmp.name)/'worker', destination=Path(tmp.name)/'published',
                                    registry=scheduler.SCHOOLS)
        self.args.destination.mkdir()
        self.teams = reader.registry(scheduler.SCHOOLS)
        self.assertEqual(len(self.teams), 138)
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        scheduler.initialize(db)
        def record(ids, year, now):
            data={team:[dict(name='Test Player', position='QB', direction='outgoing',
                             origin='School', destination='', date='')] for team in ids}
            scheduler.publish(db, f'{year}/player/portal', '/player/portal', data, now, 'CollegeFootballData API')
        record(self.teams,2026,50)
        record(self.teams,2027,100)
        record(['2633','61'],2027,200)
        scheduler.export_team_views(db,self.args.source,2026,2027)
        stage(self.args)
        self.fd = os.open(self.args.destination,os.O_DIRECTORY)
        self.addCleanup(os.close,self.fd)

    def test_newest_cohort_and_auth(self):
        server = reader.Server(0,directory=self.fd,teams=self.teams,auth=b'Bearer fixture')
        self.addCleanup(server.server_close)
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        self.addCleanup(server.shutdown)
        def get(path,auth=True):
            c=http.client.HTTPConnection(*server.server_address, timeout=4)
            try:
                c.request('GET',path,headers={'Authorization':'Bearer fixture'} if auth else {})
                reply=c.getresponse()
                return reply.status,reply.read()
            finally: c.close()
        path='/v1/teams/0?portal=current'
        self.assertEqual(get(path,False)[0],401)
        self.assertEqual(get(path+'&extra=1')[0],404)
        code,body=get(path)
        self.assertEqual(code,200)
        result=json.loads(body)
        self.assertEqual([result[k] for k in ['programs','year','observedAt']],[138,2027,200])
        self.assertEqual({r['team'] for r in result['records']},{'61','2633'})
        self.assertEqual(len(json.loads(get('/v1/teams/2633?history=1')[1])['records']),2)
        self.assertEqual(get('/v1/teams/2633')[0],200)

    def test_no_partial_or_inconsistent_publish(self):
        (self.args.destination/'history-61.json').unlink()
        with self.assertRaises(ValueError): reader.portal_snapshot(self.fd,self.teams)
        f=self.args.source/'history-2633.json'
        contents=json.loads(f.read_text())
        for field,value in [('observedAt',201),('outgoing',4)]:
            copy=json.loads(json.dumps(contents))
            copy['cycles'][0][field]=value
            f.write_text(json.dumps(copy))
            stage(self.args)
            with self.assertRaises(ValueError): reader.portal_snapshot(self.fd,self.teams)

if __name__=='__main__':
    unittest.main()
