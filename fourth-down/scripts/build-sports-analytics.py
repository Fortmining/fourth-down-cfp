"""Reduce a downloaded SDV Parquet + ESPN FPI capture. Build-time only; no app runtime dependency.
Usage: python build-sports-analytics.py /path/to/pbp.parquet /path/to/fpi.json
Requires duckdb in the build environment. Output is a dated, bounded static snapshot.
"""
import sys,json,pathlib,datetime,hashlib,math
import duckdb
root=pathlib.Path(__file__).resolve().parents[1]
source=pathlib.Path(sys.argv[1]);fpi=json.loads(pathlib.Path(sys.argv[2]).read_text())
season=2026
if fpi.get('requestedSeason',{}).get('year')!=season:raise ValueError('Wrong FPI season')
inventory=json.loads((root/'app/data/pulse-teams-2026.json').read_text())['teams'];teams={t['id']:{'id':t['id'],'name':t['name'],'conference':t['conference']} for t in inventory}
c=duckdb.connect();c.read_parquet(str(source)).create_view('raw')
c.execute('''create view eligible as select * from raw where completed=true and season=2026 and id_play is not null and isfinite(EPA) and (rush=1 or "pass"=1) and coalesce(penalty_no_play,0)=0''')
c.execute('''create view clean as select * from eligible where (game_id,id_play) not in (select game_id,id_play from eligible group by 1,2 having count(distinct EPA)>1 or count(distinct pos_team)>1) qualify row_number() over(partition by game_id,id_play order by game_row_number desc nulls last)=1''')
c.execute('''create view plays as select *,case when pos_team=home then home_team_id when pos_team=away then away_team_id else null end as offense_id,case when def_pos_team=home then home_team_id when def_pos_team=away then away_team_id else null end as defense_id from clean''')
for side,field in [('offense','offense_id'),('defense','defense_id')]:
 rows=c.execute(f'''select {field},count(*),count(distinct game_id),avg(EPA),avg(case when EPA>0 then 1.0 else 0 end),avg(EPA) filter(where rush=1),avg(EPA) filter(where "pass"=1) from plays group by 1''').fetchall()
 for team_id,plays,games,epa,success,rush,dropback in rows:
  if team_id in teams:teams[team_id][side]={'plays':plays,'games':games,'epaPerPlay':round(epa,4),'successRate':round(success,4),'rushEpa':round(rush,4) if rush is not None else None,'dropbackEpa':round(dropback,4) if dropback is not None else None}
names={cat['name']:cat.get('names',[]) for cat in fpi.get('categories',[])}
for row in fpi.get('teams',[]):
 team_id=str(row.get('team',{}).get('id',''))
 if team_id not in teams:continue
 categories={cat.get('name'):dict(zip(names.get(cat.get('name'),[]),cat.get('values',[]))) for cat in row.get('categories',[])}
 rating=categories.get('fpi',{});value=rating.get('fpi');rank=rating.get('fpirank')
 if isinstance(value,(int,float)) and math.isfinite(value) and isinstance(rank,(int,float)) and 1<=rank<=len(teams):teams[team_id]['fpi']={'rating':round(value,2),'rank':int(rank)}
# Game summaries are small enough to join existing Game Center data without an extra request.
games={}
for game,team,plays,epa,success,wpa in c.execute('''select game_id,offense_id,count(*),avg(EPA),avg(case when EPA>0 then 1.0 else 0 end),sum(wpa) filter(where isfinite(wpa)) from plays group by 1,2''').fetchall():
 if team in teams:games.setdefault(str(game),{})[team]={'plays':plays,'epaPerPlay':round(epa,4),'successRate':round(success,4),'wpa':round(wpa,4) if wpa is not None else None}
start,end=c.execute('select min(start_date),max(start_date) from plays').fetchone();eligible=c.execute('select count(*) from eligible').fetchone()[0];clean=c.execute('select count(*) from plays').fetchone()[0]
result={'season':season,'generatedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'throughGameDate':end,'fpiUpdatedAt':fpi.get('lastUpdated'),'sources':{'epa':'https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/cfbfastR_cfb_pbp','fpi':'https://www.espn.com/college-football/fpi','archiveSha256':hashlib.file_digest(source.open('rb'),'sha256').hexdigest()},'coverage':{'supportedTeams':len(teams),'epaTeams':sum('offense' in t and 'defense' in t for t in teams.values()),'fpiTeams':sum('fpi' in t for t in teams.values()),'games':len(games),'eligiblePlays':eligible,'includedPlays':clean,'excludedDuplicateOrConflictingPlays':eligible-clean},'teams':list(teams.values()),'games':games}
out=root/'app/data/sports-analytics-2026.json';raw=json.dumps(result,separators=(',',':'),allow_nan=False)
if len(raw)>2_000_000:raise ValueError('Snapshot exceeded size limit')
tmp=out.with_suffix('.tmp');tmp.write_text(raw+'\n');tmp.replace(out)
print(json.dumps({'bytes':len(raw),**result['coverage']}))
