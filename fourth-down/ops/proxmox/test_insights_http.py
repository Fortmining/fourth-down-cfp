import unittest,tempfile,os,json
from pathlib import Path
from team_views_http import read_insight,INSIGHT_PATH
class InsightTests(unittest.TestCase):
 def test_fixed_routes_only(self):
  for path in ['/v1/insights/power','/v1/insights/heisman']:self.assertIsNotNone(INSIGHT_PATH.fullmatch(path))
  for path in ['/v1/insights/../power','/v1/insights/power?x=1','//v1/insights/power','/v1/insights/roster']:self.assertIsNone(INSIGHT_PATH.fullmatch(path))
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
