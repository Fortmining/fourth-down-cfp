"""Build reproducible opponent-adjusted rankings. No provider key or runtime dependency.
Run with a Python environment containing duckdb/numpy/scipy and a directory of
SportsDataverse cfbfastR PBP, ESPN schedules/player_box and annual team talent.
2024 fits, 2025 selects regularization, 2026 is an untouched forward test.
Historical snapshots are retrospective reconstructions, not archived forecasts.
"""
import pathlib,json,sys,datetime,hashlib
import duckdb,numpy as np
from scipy.linalg import solve
ROOT=pathlib.Path(sys.argv[2]) if len(sys.argv)>2 else pathlib.Path(__file__).resolve().parents[1];DATA=pathlib.Path(sys.argv[1]);DB=duckdb.connect(config={'threads':1,'memory_limit':'96MB','preserve_insertion_order':False})
NOW=datetime.datetime.now(datetime.timezone.utc).isoformat(); inventory=json.loads((ROOT/'app/data/pulse-teams-2026.json').read_text())['teams']; IDS=[str(t['id']) for t in inventory];IX={t:i for i,t in enumerate(IDS)};N=len(IDS)
def rows(file):
 r=DB.execute(f"select * from '{DATA/file}.parquet'");keys=[d[0] for d in r.description];return [dict(zip(keys,x)) for x in r.fetchall()]
def date(s):return str(s).replace(' ','T').replace('+00:00','Z')
def day(s):return date(s)[:10]
def num(v):
 try:return float(str(v).replace(',',''))
 except:return 0.
seasons={}
for year in [2024,2025,2026]:
 schedule=rows(f'cfb_schedule_{year}');games=[]
 for g in schedule:
  g={**g,'id':str(g['game_id']),'home':str(g['home_id']),'away':str(g['away_id']),'date':date(g['game_date'])}
  if g['home'] in IX and g['away'] in IX and g['status']=='STATUS_FINAL' and g['date']<NOW:games.append(g)
 path=DATA/f'play_by_play_{year}.parquet'
 # Preserve original source archive; deduplicate plays and reject conflicting EPA.
 DB.execute(f'''create or replace view plays as with eligible as (select game_id,id_play,pos_team,game_row_number,EPA,case when pos_team=home then cast(home_team_id as varchar) when pos_team=away then cast(away_team_id as varchar) end as offense,case when def_pos_team=home then cast(home_team_id as varchar) when def_pos_team=away then cast(away_team_id as varchar) end as defense from '{path}' where completed=true and id_play is not null and isfinite(EPA) and (rush=1 or "pass"=1) and coalesce(penalty_no_play,0)=0), conflicts as (select game_id,id_play from eligible group by 1,2 having count(distinct EPA)>1 or count(distinct pos_team)>1) select * from eligible where (game_id,id_play) not in (select * from conflicts) qualify row_number() over(partition by game_id,id_play order by game_row_number desc nulls last)=1''')
 grouped=DB.execute('select cast(game_id as varchar),offense,defense,count(*),avg(EPA) from plays group by 1,2,3').fetchall()
 gameMap={g['id']:g for g in games};epa=[(gid,o,d,n,e) for gid,o,d,n,e in grouped if gid in gameMap and o in IX and d in IX and n>=10]
 talent={str(t['team_id']):t['talent_composite'] for t in rows(f'cfb_team_talent_{year}') if t['talent_composite'] is not None};tv=np.array([talent.get(i,np.median(list(talent.values()))) for i in IDS]);tv=(tv-tv.mean())/(tv.std() or 1)
 seasons[year]={'games':games,'epa':epa,'talent':tv,'talentCoverage':len(set(talent)&set(IDS)),'allSchedule':schedule}
 print('read',year,len(games),len(epa),flush=True)
def snapshot(year,cutoff,penalty=500):
 s=seasons[year];games=[g for g in s['games'] if g['date']<cutoff];gm={g['id']:g for g in games};epa=[r for r in s['epa'] if r[0] in gm]
 A=np.zeros((len(epa),2*N));y=[];w=[]
 for k,(_,o,d,n,e) in enumerate(epa):A[k,IX[o]]=1;A[k,N+IX[d]]=-1;y.append(e);w.append(n)
 y=np.array(y);w=np.array(w);mu=np.average(y,weights=w) if len(y) else 0
 coef=solve(A.T@(w[:,None]*A)+np.eye(2*N)*penalty,A.T@(w*(y-mu)),assume_a='pos') if len(y) else np.zeros(2*N)
 off=coef[:N];defense=coef[N:];net=off+defense
 sos=np.zeros(N);quality=np.zeros(N);recent=np.zeros(N);counts=np.zeros(N);wins=np.zeros(N);loss=np.zeros(N);raw=np.zeros(N);rawN=np.zeros(N);last={i:[] for i in IDS};opponents={i:[] for i in IDS}
 epaMap={(gid,o):e for gid,o,d,n,e in epa}
 for g in sorted(games,key=lambda g:g['date']):
  h,a=IX[g['home']],IX[g['away']];hs,aws=g['home_score'],g['away_score']
  for i,j,tid,other,won in [(h,a,g['home'],g['away'],hs>aws),(a,h,g['away'],g['home'],aws>hs)]:
   counts[i]+=1;wins[i]+=won;loss[i]+=not won;sos[i]+=net[j];quality[i]+=won/(1+np.exp(-net[j]*5));opponents[tid].append(other)
   if (g['id'],tid) in epaMap and (g['id'],other) in epaMap:
    value=epaMap[g['id'],tid]-epaMap[g['id'],other]+net[j];last[tid].append(value);raw[i]+=epaMap[g['id'],tid]-epaMap[g['id'],other];rawN[i]+=1
 for tid,i in IX.items():recent[i]=np.mean(last[tid][-3:]) if last[tid] else 0
 sos=np.divide(sos,np.maximum(counts,1));quality=np.divide(quality,np.maximum(counts,1));raw=np.divide(raw,np.maximum(rawN,1))
 features=np.column_stack([net*100,sos*100,quality*10,s['talent'],(recent-net)*100])
 return {'features':features,'off':off,'defense':defense,'net':net,'sos':sos,'quality':quality,'recent':recent,'counts':counts,'wins':wins,'losses':loss,'raw':raw,'games':games,'epaGames':len(set(r[0] for r in epa)),'opponents':opponents}
def examples(year,penalty):
 s=seasons[year];X=[];Y=[];meta=[]
 # One snapshot at each target week; every input game ended before target week.
 for week in sorted(set(g['week'] for g in s['games'] if g['season_type']==2 and g['week']>=5)):
  targets=[g for g in s['games'] if g['week']==week and g['season_type']==2];cutoff=min(g['date'] for g in targets);snap=snapshot(year,cutoff,penalty)
  for g in targets:
   h,a=IX[g['home']],IX[g['away']]
   if min(snap['counts'][h],snap['counts'][a])<3:continue
   X.append([*(snap['features'][h]-snap['features'][a]),0 if g['neutral_site'] else 1]);Y.append(g['home_score']-g['away_score']);meta.append({'home':0 if g['neutral_site'] else 1,'winRate':snap['wins'][h]/snap['counts'][h]-snap['wins'][a]/snap['counts'][a],'rawEpa':snap['raw'][h]-snap['raw'][a]})
 return np.array(X),np.array(Y),meta
def fit(X,y,alpha):
 scale=X.std(axis=0);scale[scale==0]=1;Z=X/scale
 b=solve(Z.T@Z+np.eye(X.shape[1])*alpha,Z.T@y,assume_a='pos');return b/scale
best=None;trials=[]
for penalty in [100,500,2000]:
 train=examples(2024,penalty);val=examples(2025,penalty)
 for alpha in [1,10,100]:
  coef=fit(train[0],train[1],alpha);pred=val[0]@coef;rmse=float(np.sqrt(np.mean((pred-val[1])**2)));trials.append({'epaShrinkage':penalty,'regressionPenalty':alpha,'validationRMSE':round(rmse,4)})
  if best is None or rmse<best[0]:best=(rmse,penalty,alpha,train,val)
_,penalty,alpha,train,val=best
# Both development years may now fit coefficients; 2026 has never selected them.
X=np.vstack([train[0],val[0]]);Y=np.concatenate([train[1],val[1]]);coef=fit(X,Y,alpha);test=examples(2026,penalty)
def evaluate(pred,y):return {'games':len(y),'rmse':round(float(np.sqrt(np.mean((pred-y)**2))),3),'mae':round(float(np.mean(abs(pred-y))),3),'winnerAccuracy':round(float(np.mean((pred>0)==(y>0))),4)}
baselines={}
for label,key in [('winRate','winRate'),('rawEPA','rawEpa')]:
 B=np.array([[m[key],m['home']] for m in train[2]+val[2]]);b=fit(B,Y,10);T=np.array([[m[key],m['home']] for m in test[2]]);baselines[label]=evaluate(T@b,test[1])
baselines['homeOnly']=evaluate(np.repeat(float(Y.mean()),len(test[1])),test[1])
report={'trainingSeason':2024,'validationSeason':2025,'holdoutSeason':2026,'through':max(g['date'] for g in seasons[2026]['games']),'method':'Forward week splits; no target-week or later outcomes/plays in predictors. Retrospective revised EPA, not contemporaneously archived forecasts. Annual roster talent treated as a preseason input. Hyperparameters selected on 2025 only.','parameters':{'epaShrinkage':penalty,'regressionPenalty':alpha,'featureNames':['opponentAdjustedEPA','scheduleStrength','qualityWins','rosterTalent','recentPerformance','homeField'],'coefficients':coef.round(6).tolist()},'trials':trials,'holdout':evaluate(test[0]@coef,test[1]),'baselines':baselines}
print('BACKTEST',json.dumps(report),flush=True)
# Publish latest and actual weekly retrospective snapshots. No invented movement.
start=datetime.datetime(2026,10,26,12,tzinfo=datetime.timezone.utc);end=min(datetime.datetime.now(datetime.timezone.utc),datetime.datetime(2027,1,25,12,tzinfo=datetime.timezone.utc));cutoffs=[(start+datetime.timedelta(weeks=i)).isoformat().replace('+00:00','Z') for i in range((end-start).days//7+1)][-10:]
packets=[]
for cutoff in cutoffs:
 snap=snapshot(2026,cutoff,penalty);ratings=snap['features']@coef[:5];order=sorted(range(N),key=lambda i:(-ratings[i],IDS[i]));orank={i:r+1 for r,i in enumerate(sorted(range(N),key=lambda i:-snap['off'][i]))};drank={i:r+1 for r,i in enumerate(sorted(range(N),key=lambda i:-snap['defense'][i]))};previous={r['id']:r['rank'] for r in packets[-1]['teams']} if packets else {}
 teams=[]
 for rank,i in enumerate(order,1):
  t=inventory[i];contributions=snap['features'][i]*coef[:5];drivers=sorted(zip(report['parameters']['featureNames'][:5],contributions),key=lambda x:-abs(x[1]))[:2]
  teams.append({**t,'rank':rank,'movement':previous.get(t['id'],rank)-rank if previous else None,'rating':round(float(ratings[i]),3),'offenseRank':orank[i],'defenseRank':drank[i],'offenseEPA':round(float(snap['off'][i]),4),'defenseEPA':round(float(snap['defense'][i]),4),'scheduleStrength':round(float(snap['sos'][i]),4),'qualityWinScore':round(float(snap['quality'][i]),4),'games':int(snap['counts'][i]),'fbsRecord':f"{int(snap['wins'][i])}-{int(snap['losses'][i])}",'talentAvailable':any(str(x['team_id'])==t['id'] for x in rows('cfb_team_talent_2026')),'drivers':[{'metric':k,'points':round(float(v),2)} for k,v in drivers]})
 packets.append({'asOf':cutoff,'through':max(g['date'] for g in snap['games']),'games':len(snap['games']),'epaGames':snap['epaGames'],'teams':teams})
# Overall records include FCS games; ranking features and backtest remain FBS vs FBS.
for packet in packets:
 for t in packet['teams']:
  games=[g for g in seasons[2026]['allSchedule'] if g['status']=='STATUS_FINAL' and date(g['game_date'])<packet['asOf'] and t['id'] in [str(g['home_id']),str(g['away_id'])]]
  wins=sum((str(g['home_id'])==t['id'] and g['home_score']>g['away_score']) or (str(g['away_id'])==t['id'] and g['away_score']>g['home_score']) for g in games);t['record']=f'{wins}-{len(games)-wins}'
result={'version':1,'model':'fd-power-1','season':2026,'generatedAt':NOW,'sources':{'plays':'https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/cfbfastR_cfb_pbp','schedule':'https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_cfb_schedules','talent':'https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/cfb_team_talent'},'backtest':report,'snapshots':packets,'latest':packets[-1]}
(ROOT/'app/data/power-rankings-2026.json').write_text(json.dumps(result,separators=(',',':'),allow_nan=False)+'\n')
(ROOT/'docs/POWER-RANKINGS-BACKTEST.json').write_text(json.dumps(report,indent=2)+'\n')
