"""Reconstruct weekly Heisman contender snapshots from game-level public box scores.
2024 fits a ridge model to log(1+official vote points); 2025 chooses shrinkage.
2026 scores are independent model indices, never voting or win probabilities.
"""
import pathlib,json,sys,datetime,re
import duckdb,numpy as np
from scipy.linalg import solve
from scipy.spatial.distance import cdist
ROOT=pathlib.Path(sys.argv[2]) if len(sys.argv)>2 else pathlib.Path(__file__).resolve().parents[1];DATA=pathlib.Path(sys.argv[1]);DB=duckdb.connect(config={'threads':1,'memory_limit':'96MB','preserve_insertion_order':False});NOW=datetime.datetime.now(datetime.timezone.utc).isoformat()
TEAMS={str(t['id']):t for t in json.loads((ROOT/'app/data/pulse-teams-2026.json').read_text())['teams']};catalog=json.loads((ROOT/'app/data/player-image-catalog-2026.json').read_text())['teams'];positions={p['espnId']:p['position'] for t in catalog.values() for p in t['players']};images={p['espnId'] for t in catalog.values() for p in t['players'] if p['image']=='available'}
VOTES={2024:{'Travis Hunter':2231,'Ashton Jeanty':2017,'Dillon Gabriel':516,'Cam Ward':229,'Cam Skattebo':170,'Bryson Daily':69,'Tyler Warren':52,'Shedeur Sanders':47,'Kurtis Rourke':22,'Kyle McCord':9},2025:{'Fernando Mendoza':2362,'Diego Pavia':1435,'Jeremiyah Love':719,'Julian Sayin':432,'Jacob Rodriguez':295,'Jeremiah Smith':84,'Gunner Stockton':43,'Trinidad Chambliss':23,'Caleb Downs':22,'Haynes King':18}}
SOURCES={str(y):f'https://www.heisman.com/wp-content/uploads/{y}/12/'+('Heisman-Press-Packet-2024.pdf' if y==2024 else '2025-Heisman-Trophy-Press-Packet-FINAL.pdf') for y in VOTES}
FIELDS=['passingYards','passingTouchdowns','interceptions','rushingAttempts','rushingYards','rushingTouchdowns','receptions','receivingYards','receivingTouchdowns','totalTackles','sacks','tacklesForLoss','passesDefended','interceptionTouchdowns','fumblesLost']
def num(v):
 try:return float(str(v).replace(',',''))
 except:return 0.
def rows(file):
 columns=','.join(['athlete_id','athlete_name','team_id','game_id','category']+FIELDS) if file.startswith('player_box') else '*'
 output=[]
 with duckdb.connect(config={'threads':1,'memory_limit':'32MB','preserve_insertion_order':False}) as db:
  cursor=db.execute(f"select {columns} from '{DATA/file}.parquet'");keys=[d[0] for d in cursor.description]
  while batch:=cursor.fetchmany(2048):
   output.extend({k:v for k,v in zip(keys,row) if v is not None} for row in batch)
 return output

seasons={y:{'games':rows(f'cfb_schedule_{y}'),'box':None} for y in [2024,2025,2026]}
for s in seasons.values():
 for g in s['games']:g.update({'id':str(g['game_id']),'home':str(g['home_id']),'away':str(g['away_id'])})
 s['gameMap']={g['id']:g for g in s['games']}
def snapshot(year,cutoff):
 s=seasons[year];
 if s['box'] is None:s['box']=rows(f'player_box_{year}')
 games={g['id']:g for g in s['games'] if g['status']=='STATUS_FINAL' and g['game_date']<cutoff};records={t:[0,0] for t in TEAMS}
 for g in games.values():
  for team,won in [(g['home'],g['home_score']>g['away_score']),(g['away'],g['away_score']>g['home_score'])]:
   if team in records:records[team][0]+=int(won);records[team][1]+=1
 players={}
 for row in s['box']:
  gid=str(row['game_id']);tid=str(row['team_id']);pid=str(row['athlete_id'])
  if gid not in games or tid not in TEAMS:continue
  p=players.setdefault(pid,{'id':pid,'name':row['athlete_name'],'teamId':tid,'stats':{k:0. for k in FIELDS},'games':{},'categories':set()});p['categories'].add(row['category']);g=p['games'].setdefault(gid,{**{k:0. for k in FIELDS},'id':gid,'date':games[gid]['game_date'],'opponent':games[gid]['away_team'] if games[gid]['home']==tid else games[gid]['home_team']})
  for k in FIELDS:
   # Defensive interceptions live in the interceptions category, never charge a QB.
   val=num(row.get(k)) if k!='interceptions' or row['category']=='passing' else 0
   p['stats'][k]+=val;g[k]+=val
  if row['category']=='interceptions':p['stats']['defensiveInterceptions']=p['stats'].get('defensiveInterceptions',0)+num(row.get('interceptions'))
 eligible=[]
 for p in players.values():
  st=p['stats'];ng=len(p['games']);wr=records[p['teamId']];winRate=wr[0]/max(wr[1],1)
  if ng<3 or not (st['passingYards']/ng>=150 or st['rushingYards']/ng>=50 or st['receivingYards']/ng>=50 or st['totalTackles']/ng>=3):continue
  position=positions.get(p['id']) if year==2026 else None
  position=position or ('QB' if st['passingYards']>max(st['rushingYards'],st['receivingYards']) else 'RB' if st['rushingYards']>st['receivingYards'] else 'WR' if st['receivingYards']>100 else 'DEF')
  recent=sorted(p['games'].values(),key=lambda x:x['date'],reverse=True)[:3];recentTD=np.mean([g['passingTouchdowns']+g['rushingTouchdowns']+g['receivingTouchdowns'] for g in recent]);recentYards=np.mean([g['passingYards']+g['rushingYards']+g['receivingYards'] for g in recent]);
  feature=[st['passingYards']/ng/100,st['passingTouchdowns']/ng,st['interceptions']/ng,st['rushingYards']/ng/100,st['receivingYards']/ng/100,(st['rushingTouchdowns']+st['receivingTouchdowns'])/ng,st['totalTackles']/ng/10,st['sacks']/ng,st.get('defensiveInterceptions',0)/ng,st['passesDefended']/ng,winRate,recentTD,recentYards/100,1.]
  eligible.append({**p,'features':feature,'position':position,'gamesPlayed':ng,'recent':recent,'teamRecord':f'{wr[0]}-{wr[1]-wr[0]}'})
 return eligible
def train(rows,alpha,positiveWeight=1):
 X=np.array([p['features'] for p in rows]);y=np.array([np.log1p(p['votes']) for p in rows]);scale=X.std(axis=0);scale[scale==0]=1;Z=X/scale
 w=np.array([positiveWeight if p['votes']>0 else 1 for p in rows]);return solve(Z.T@(w[:,None]*Z)+alpha*np.eye(X.shape[1]),Z.T@(w*y),assume_a='pos')/scale
trainRows=[{'features':p['features'],'name':p['name']} for p in snapshot(2024,'2024-12-09T00:00:00Z')];seasons[2024]['box']=[]
validation=[{'features':p['features'],'name':p['name']} for p in snapshot(2025,'2025-12-08T00:00:00Z')];seasons[2025]['box']=[]
for year,rs in [(2024,trainRows),(2025,validation)]:
 found=set()
 for p in rs:p['votes']=VOTES[year].get(p['name'],0);found.add(p['name'])
 missing=set(VOTES[year])-found
 if missing:raise ValueError('Missing historical voting identities: '+str(missing))
def predictor(rs,alpha,weight,gamma=None):
 if gamma is None:
  coef=train(rs,alpha,weight);return lambda ps:np.array([p['features'] for p in ps])@coef
 X=np.array([p['features'] for p in rs]);scale=X.std(axis=0);scale[scale==0]=1;X=X/scale;y=np.array([np.log1p(p['votes']) for p in rs]);w=np.array([weight if p['votes']>0 else 1 for p in rs])
 # One Fortran-ordered matrix, transformed in place. Avoid three simultaneous
 # N-by-N distance/kernel copies on the existing 512 MB private host.
 K=np.empty((len(X),len(X)),dtype=np.float64,order='F');np.matmul(X,X.T,out=K);K*=-2
 norm=np.sum(X*X,axis=1);K+=norm[:,None];K+=norm[None,:];np.maximum(K,0,out=K);K*=-gamma;np.exp(K,out=K);K.flat[::len(X)+1]+=alpha/w
 dual=solve(K,y,assume_a='pos',overwrite_a=True,check_finite=False)
 def predict(ps):
  distances=cdist(np.array([p['features'] for p in ps])/scale,X,'sqeuclidean');distances*=-gamma;np.exp(distances,out=distances);return distances@dual
 return predict

print('Heisman model pools',len(trainRows),len(validation),flush=True)
trials=[]
for gamma in [None,.01,.05,.2]:
 for alpha in [1,10,100]:
  for weight in [1,20]:
   predict=predictor(trainRows,alpha,weight,gamma);scores=predict(validation);ranked=[p for _,p in sorted(zip(scores.tolist(),validation),key=lambda x:-x[0])];top=ranked[:10];recall=sum(p['votes']>0 for p in top);ndcg=sum(p['votes']/np.log2(i+2) for i,p in enumerate(top));trials.append({'penalty':alpha,'positiveWeight':weight,'kernelGamma':gamma,'top10Recovered':recall,'voteWeightedDCG':round(float(ndcg),2)})
chosen=max(trials,key=lambda x:(x['top10Recovered'],x['voteWeightedDCG']));predict=predictor(trainRows+validation,chosen['penalty'],chosen['positiveWeight'],chosen['kernelGamma']);snapshots=[]
start=datetime.datetime(2026,10,26,12,tzinfo=datetime.timezone.utc);end=min(datetime.datetime.now(datetime.timezone.utc),datetime.datetime(2027,1,25,12,tzinfo=datetime.timezone.utc));cutoffs=[(start+datetime.timedelta(weeks=i)).isoformat().replace('+00:00','Z') for i in range((end-start).days//7+1)][-10:]
for cutoff in cutoffs:
 ps=snapshot(2026,cutoff);scores=predict(ps);
 for p,score in zip(ps,scores):p['modelScore']=float(score)
 ranked=sorted(ps,key=lambda p:(-p['modelScore'],p['id']));previous=snapshots[-1]['ranks'] if snapshots else {};ranks={p['id']:i+1 for i,p in enumerate(ranked)};top=[]
 for rank,p in enumerate(ranked[:10],1):
  st=p['stats'];future=sorted([g for g in seasons[2026]['games'] if p['teamId'] in [g['home'],g['away']] and g['game_date']>=cutoff],key=lambda g:g['game_date'])[:2]
  upcoming=[{'id':g['id'],'date':g['game_date'],'opponent':g['away_team'] if g['home']==p['teamId'] else g['home_team'],'status':g['status']} for g in future];top.append({k:p[k] for k in ['id','name','teamId','position','gamesPlayed','teamRecord','stats','recent']}|{'rank':rank,'movement':previous.get(p['id'],rank)-rank if p['id'] in previous else None,'score':round(float(p['modelScore']),4),'headshot':f"https://a.espncdn.com/i/headshots/college-football/players/full/{p['id']}.png" if p['id'] in images else None,'teamName':TEAMS[p['teamId']]['name'],'upcoming':upcoming})
 snapshots.append({'asOf':cutoff,'through':max(g['game_date'] for g in seasons[2026]['games'] if g['status']=='STATUS_FINAL' and g['game_date']<cutoff),'candidates':len(ranked),'ranks':ranks,'contenders':top})
# Retain full ranks only while constructing movement, keep the published packet small.
for s in snapshots:s.pop('ranks')
result={'version':1,'season':2026,'model':'fd-heisman-1','generatedAt':NOW,'label':'Independent Fourth Down projections — not official Heisman voting','methodology':'Kernel or linear ridge regression, selected on 2025, on passing, rushing, receiving and defensive production per game, team win rate and last-three-game performance. Fitted to 2024 and 2025 log vote points; shrinkage selected using 2025 ranking quality. Two seasons provide limited evidence, especially for defenders and two-way players. Scores are model indices, not win probabilities. Earlier weeks are retrospective reconstructions.','validation':{'selectionSeason':2025,'trials':trials,'chosen':chosen,'features':['passYardsPerGame','passTDPerGame','interceptionsPerGame','rushYardsPerGame','receiveYardsPerGame','scrimmageTDPerGame','tacklesPerGame','sacksPerGame','defensiveInterceptionsPerGame','passesDefendedPerGame','teamWinRate','recentTDPerGame','recentYardsPerGame','intercept'],'modelFamily':'Gaussian kernel ridge' if chosen['kernelGamma'] is not None else 'linear ridge'},'sources':{'statistics':'https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_cfb_player_box','schedule':'https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_cfb_schedules','voting':SOURCES},'snapshots':snapshots,'latest':snapshots[-1],'officialAnnouncement':None}
(ROOT/'app/data/heisman-race-2026.json').write_text(json.dumps(result,separators=(',',':'),allow_nan=False)+'\n');print(json.dumps({'validation':chosen,'contenders':[(p['name'],p['position'],p['teamName']) for p in result['latest']['contenders']]}))
