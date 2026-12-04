import unittest,tempfile,os,json
from pathlib import Path
from team_views_http import read_insight,read_national,INSIGHT_PATH,PLAYER_PATH,read_players
class InsightTests(unittest.TestCase):
 def test_player_resources_are_bounded_and_exact(self):
  for target in ['/v1/teams/0?players=2633','/v1/teams/0?players=index','/v1/teams/0?players=coverage']:self.assertIsNotNone(PLAYER_PATH.fullmatch(target))
  for target in ['/v1/teams/1?players=index','/v1/teams/0?players=../secret','/v1/teams/0?players=index&x=1']:self.assertIsNone(PLAYER_PATH.fullmatch(target))
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/'players-2633.json';p.write_text(json.dumps({'season':2026,'capturedAt':'2026-12-04','players':[]}));fd=os.open(d,os.O_RDONLY|os.O_DIRECTORY)
   try:
    self.assertTrue(read_players(fd,'2633'))
    p.unlink();p.symlink_to('/etc/hosts')
    with self.assertRaises(OSError):read_players(fd,'2633')
   finally:os.close(fd)
 def test_fixed_routes_only(self):
  for path in ['/v1/insights/power','/v1/insights/heisman']:self.assertIsNotNone(INSIGHT_PATH.fullmatch(path))
  for path in ['/v1/insights/../power','/v1/insights/power?x=1','//v1/insights/power','/v1/insights/roster']:self.assertIsNone(INSIGHT_PATH.fullmatch(path))
 def test_national_summary_uses_only_two_bounded_insight_files(self):
  with tempfile.TemporaryDirectory() as directory:
   for kind in ['power','heisman']:
    (Path(directory)/('insights-'+kind+'.json')).write_text(json.dumps({'version':1,'season':2026,'model':'fd-'+kind+'-1','snapshots':[{'asOf':'2026-11-30'}]}))
   fd=os.open(directory,os.O_RDONLY|os.O_DIRECTORY)
   try:
    packet=json.loads(read_national(fd));self.assertEqual(set(packet),{'power','heisman'});self.assertEqual(packet['power']['model'],'fd-power-1');self.assertEqual(packet['heisman']['model'],'fd-heisman-1')
   finally:os.close(fd)
 def test_bounded_regular_file_and_schema(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/'insights-power.json';p.write_text(json.dumps({'version':1,'season':2026,'model':'fd-power-1','snapshots':[{'asOf':'2026-11-30'}]}));fd=os.open(d,os.O_RDONLY|os.O_DIRECTORY)
   try:
    self.assertTrue(read_insight(fd,'power'))
    p.write_text('{}')
    with self.assertRaises(ValueError):read_insight(fd,'power')
    p.unlink();p.symlink_to('/etc/hosts')
    with self.assertRaises(OSError):read_insight(fd,'power')
   finally:os.close(fd)
if __name__=='__main__':unittest.main()
