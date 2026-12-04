"""Refresh public ESPN identities and decoded portraits, plus official Tennessee stats.
Run on the existing host. No CFBD requests, keys or paid services.
"""
import concurrent.futures, datetime, hashlib, io, json, os, pathlib, re, sys, urllib.request, urllib.error
from PIL import Image
root=pathlib.Path(sys.argv[1]); source=pathlib.Path(sys.argv[2]); root.mkdir(parents=True,exist_ok=True)
now=datetime.datetime.now(datetime.timezone.utc).isoformat(); season=2026
inventory=json.loads((source/'pulse-teams-2026.json').read_text())['teams']
cachefile=root/'image-cache.json'; cache=json.loads(cachefile.read_text()) if cachefile.exists() else {}
def get(url,limit=6000000):
 with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'FourthDownRoster/1.0'}),timeout=30) as r:
  body=r.read(limit+1)
  if len(body)>limit:raise ValueError('Oversize source')
  return body

def roster(t):
 url=f"https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/{t['id']}/roster?season={season}&limit=1000"
 p=json.loads(get(url)); assert str(p['team']['id'])==t['id'] and p['season']['year']==season
 players=[]
 for group in p['athletes']:
  for a in group['items']:
   if not re.fullmatch(r'[1-9][0-9]{0,11}',a['id']):continue
   image=f"https://a.espncdn.com/i/headshots/college-football/players/full/{a['id']}.png"
   # URL must identify the exact provider athlete, not a recruiting or school ID.
   if a.get('headshot',{}).get('href')!=image:image=None
   players.append(dict(espnId=a['id'],name=a['displayName'],jersey=a.get('jersey') or None,position=a.get('position',{}).get('abbreviation'),headshots=[image] if image else []))
 assert 20<len(players)<250 and len({p['espnId'] for p in players})==len(players)
 return t['id'],dict(season=season,capturedAt=now,source=url,players=players,officialIds={})
packets={}; errors=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
 futures={pool.submit(roster,t):t for t in inventory}
 for f in concurrent.futures.as_completed(futures):
  try:k,p=f.result();packets[k]=p
  except Exception as e:errors.append(dict(team=futures[f]['id'],error=str(e)))
print(json.dumps(dict(rosters=len(packets),errors=errors)),flush=True)
if len(packets)!=138:raise ValueError('Incomplete refresh; previous published data retained')
unique={p['espnId']:p for t in packets.values() for p in t['players']}
def audit(item):
 id,p=item; previous=cache.get(id);age=(datetime.datetime.fromisoformat(now)-datetime.datetime.fromisoformat(previous['checkedAt'])).total_seconds() if previous else 1e10
 if previous and age<(7*86400 if previous['status']=='available' else 86400):return id,previous
 if not p['headshots']:return id,dict(status='missing',checkedAt=now)
 try:
  body=get(p['headshots'][0],3000000)
  with Image.open(io.BytesIO(body)) as image:
   image.load(); assert image.width>=32 and image.height>=32
   digest=hashlib.sha256(image.convert('RGBA').tobytes()).hexdigest()
  return id,dict(status='available',checkedAt=now,hash=digest)
 except urllib.error.HTTPError as e:return id,dict(status='missing' if e.code==404 else 'unverified',checkedAt=now)
 except Exception:return id,dict(status='unverified',checkedAt=now)
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
 for n,(id,result) in enumerate(pool.map(audit,unique.items())):
  cache[id]=result
  if n%1000==0:print('Decoded images',n,'/',len(unique),flush=True)
cachefile.write_text(json.dumps(cache))
hashes={}
for id in unique:
 if cache[id].get('hash'):hashes.setdefault(cache[id]['hash'],[]).append(id)
for ids in hashes.values():
 if len(ids)>1:
  for id in ids:cache[id]['status']='duplicate-image'
for t in packets.values():
 for p in t['players']:
  p['imageStatus']=cache[p['espnId']]['status']
  if p['imageStatus'] in ('missing','duplicate-image'):p['headshots']=[]
  elif cache[p['espnId']].get('hash'):p['_imageHash']=cache[p['espnId']]['hash']
# Try the already verified university athletics domains for missing portraits.
# Accept a photo only from an explicit player object with exact name and jersey,
# in a 2026 football roster. Failed/unsupported sites remain listed as missing.
from urllib.parse import urlparse, urljoin, quote
radio=json.loads((source/'radio-directory-2026.json').read_text())
def official_fallback(item):
 tid,packet=item
 missing=[a for a in packet['players'] if not a['headshots'] and a['imageStatus']!='duplicate-image']
 if not missing:return 0
 # Recheck the previously verified image directly before revisiting a school
 # website. A temporary roster-page failure must not erase a working portrait.
 previous=root/f'players-{tid}.json'
 old=json.loads(previous.read_text()) if previous.exists() else {}
 restored=0
 for a in missing[:]:
  prior=next((p for p in old.get('players',[]) if p['espnId']==a['espnId'] and p['name']==a['name'] and p['jersey']==a['jersey'] and p.get('officialSource')),None)
  if not prior:continue
  for url in prior.get('headshots',[]):
   if not url.startswith('https://') or 'espncdn.com' in url:continue
   try:
    with Image.open(io.BytesIO(get(url,3000000))) as image:
     image.load();assert image.width>=32 and image.height>=32
     digest=hashlib.sha256(image.convert('RGBA').tobytes()).hexdigest()
    a['headshots']=[url];a['imageStatus']='official-available';a['officialSource']=prior['officialSource'];a['_imageHash']=digest;missing.remove(a);restored+=1;break
   except Exception:continue
 if not missing:return restored
 sources=radio.get(tid,{}).get('sources',[])
 addresses=[s.get('evidenceUrl','') for s in sources if s.get('id','').startswith('official-')]
 if not addresses:return restored
 domain=urlparse(addresses[0]).hostname
 if not domain or domain in ('thevarsitynetwork.com','tunein.com','learfield.com'):return restored
 address='https://'+domain+'/sports/football/roster/2026'
 try:
  body=get(address).decode(); match=re.search(r'<script[^>]*type="application/json"[^>]*>([\s\S]*?)</script>',body)
  if not match or not re.search(r'2026[^<]{0,100}(?:Football|football)|(?:Football|football)[^<]{0,100}2026',body):return restored
  values=json.loads(match[1])
  if not isinstance(values,list):return restored
  count=restored
  for obj in values:
   if not isinstance(obj,dict) or not {'firstName','lastName','jerseyNumber','image'}<=obj.keys():continue
   val=lambda key:values[obj[key]] if isinstance(obj[key],int) and obj[key]>=0 else None
   name=str(val('firstName'))+' '+str(val('lastName'));jersey=str(val('jerseyNumber'))
   candidates=[a for a in missing if re.sub('[^a-z0-9]','',a['name'].lower())==re.sub('[^a-z0-9]','',name.lower()) and a['jersey']==jersey]
   image=val('image')
   if len(candidates)!=1 or not isinstance(image,dict) or 'absoluteUrl' not in image:continue
   url=values[image['absoluteUrl']]
   if not isinstance(url,str) or urlparse(url).hostname!=domain or not urlparse(url).path.startswith('/images/'):continue
   # Validate actual decoded bytes, then carry only the official image CDN URL.
   with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'FourthDownRoster/1.0'}),timeout=20) as response:
    final=response.url;raw=response.read(3000001)
   if len(raw)>3000000:continue
   with Image.open(io.BytesIO(raw)) as decoded:
    decoded.load();assert decoded.width>=32 and decoded.height>=32
    digest=hashlib.sha256(decoded.convert('RGBA').tobytes()).hexdigest()
   host=urlparse(final).hostname or ''
   if host not in ('images.sidearmdev.com',domain) and not host.endswith('.cloudfront.net'):continue
   selected=final if host=='images.sidearmdev.com' or (host.endswith('.cloudfront.net') and urlparse(final).path.startswith('/sidearm.nextgen.sites/')) else 'https://images.sidearmdev.com/resize?url='+quote(final,safe='')+'&width=240'
   if selected!=final:
    with Image.open(io.BytesIO(get(selected,3000000))) as decoded:decoded.load();assert decoded.width>=32 and decoded.height>=32
   a=candidates[0];a['headshots']=[selected];a['officialSource']=address;a['imageStatus']='official-available';a['_imageHash']=digest;count+=1
  return count
 except Exception:return restored
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
 print('Official fallback portraits',sum(executor.map(official_fallback,packets.items())),flush=True)

# Reject shared official placeholders as well as ESPN duplicates.
all_hashes={}
for packet in packets.values():
 for a in packet['players']:
  if a.get('_imageHash'):all_hashes.setdefault(a['_imageHash'],set()).add(a['espnId'])
for packet in packets.values():
 for a in packet['players']:
  digest=a.pop('_imageHash',None)
  if digest and len(all_hashes[digest])>1:a['headshots']=[];a['imageStatus']='duplicate-image'
# Official school statistics contain season-specific school IDs and verified bio images.
html=get('https://utsports.com/sports/football/stats/2026').decode()
pool=json.loads(re.search(r'<script[^>]*type="application/json"[^>]*>([\s\S]*?)</script>',html)[1])
groups=next(p for p in pool if isinstance(p,dict) and 'individualStats' in p)
groups=pool[groups['individualStats']]
players={}; crosswalk={}; fold=lambda s:re.sub('[^a-z0-9]','',s.lower())
fields={'individualPassingStats':('Passing',[('yards','Passing yards'),('touchdowns','TD'),('completions','Completions'),('attempts','Attempts'),('interceptions','INT')]),'individualRushingStats':('Rushing',[('net','Rushing yards'),('touchdowns','TD'),('attempts','Carries')]),'individualReceivingStats':('Receiving',[('yards','Receiving yards'),('touchdowns','TD'),('number','Receptions')]),'individualDefensiveStats':('Defense',[('totalTackles','Tackles'),('totalSacks','Sacks'),('totalTacklesForLoss','Tackles for loss'),('passesIntercepted','INT')])}
for key,(group,metrics) in fields.items():
 for ref in pool[groups[key]]:
  row={k:pool[v] if isinstance(v,int) and v>=0 else None for k,v in pool[ref].items()}
  if row.get('isAFooterStat') or not row.get('playerRosterBioId'):continue
  name=row['playerName'];name=' '.join(reversed(name.split(', '))) if ', ' in name else name
  id=str(row['playerRosterBioId']);jersey=str(row.get('playerUniform') or '')
  p=players.setdefault(id,dict(id=id,name=name,jersey=jersey,profileUrl='https://utsports.com'+row['playerUrl'],groups={}))
  p['groups'][group]=[dict(label=label,value=float(row[field])) for field,label in metrics if row.get(field) is not None and re.fullmatch(r'-?[0-9]+(?:\.[0-9]+)?',str(row[field]))]
  matches=[a for a in packets['2633']['players'] if fold(a['name'])==fold(name) and a['jersey']==jersey]
  if len(matches)==1:
   a=matches[0];crosswalk[id]=a['espnId'];p['position']=a['position']
   image=row.get('playerImageUrl','')
   if image.startswith('/images/2026/'):
    official='https://dxbhsrqyrr690.cloudfront.net/sidearm.nextgen.sites/utsports.com'+image
    if official not in a['headshots']:a['headshots'].append(official)
packets['2633']['officialIds']=crosswalk
baseline=json.loads((source/'tennessee-player-stats-2026.json').read_text())
# The official source embeds completed-game rows in its typed Nuxt payload.
completed=[]
for entry in pool:
 if not isinstance(entry,dict) or not {'date','opponent','result','score'} <= entry.keys():continue
 row={k:pool[v] if isinstance(v,int) and v>=0 else None for k,v in entry.items()}
 if row.get('result') not in ('W','L','T'):continue
 try:date=datetime.datetime.strptime(row['date'],'%m/%d/%Y').replace(tzinfo=datetime.timezone.utc)
 except (ValueError,TypeError):continue
 if date<=datetime.datetime.now(datetime.timezone.utc):completed.append((date,row['opponent']))
if not completed:raise ValueError('No verified completed-game cutoff')
date,opponent=max(completed)
through=date.strftime('%b %d, %Y').replace(' 0',' ')+' vs. '+opponent
current=list(players.values());captured=now
if len(current)<30 or len(crosswalk)<30:raise ValueError('Incomplete official statistics')
packets['2633']['statistics']=dict(season=2026,through=through,capturedAt=captured,lastCheckedAt=now,source='https://utsports.com/sports/football/stats/2026',players=current)
# Refresh all-team season totals from the existing free ESPN box-score export.
# IDs, names and same-season team membership must agree before attaching artwork.
import duckdb
archive=root/'player_box_2026.parquet'; schedulefile=root/'cfb_schedule_2026.parquet'
for tag,name,path in [('espn_cfb_player_box','player_box_2026.parquet',archive),('espn_cfb_schedules','cfb_schedule_2026.parquet',schedulefile)]:
 body=get('https://github.com/sportsdataverse/sportsdataverse-data/releases/download/'+tag+'/'+name,10000000)
 path.write_bytes(body)
db=duckdb.connect(config={'threads':1,'memory_limit':'48MB','preserve_insertion_order':False})
games={str(row[0]):row[1] for row in db.execute("select game_id,game_date from read_parquet(?) where status='STATUS_FINAL'",[str(schedulefile)]).fetchall()}
columns=['athlete_id','athlete_name','team_id','game_id','category','passingYards','passingTouchdowns','rushingYards','rushingTouchdowns','receivingYards','receivingTouchdowns','totalTackles','sacks']
rows=db.execute('select '+','.join(columns)+' from read_parquet(?)',[str(archive)]).fetchall();totals={};last={}
category_fields={'passing':('Passing',[('passingYards','Passing yards'),('passingTouchdowns','TD')]),'rushing':('Rushing',[('rushingYards','Rushing yards'),('rushingTouchdowns','TD')]),'receiving':('Receiving',[('receivingYards','Receiving yards'),('receivingTouchdowns','TD')]),'defensive':('Defense',[('totalTackles','Tackles'),('sacks','Sacks')])}
for row in rows:
 r=dict(zip(columns,row));tid=str(r['team_id']);pid=str(r['athlete_id']);gid=str(r['game_id'])
 if tid not in packets or gid not in games or r['category'] not in category_fields:continue
 candidates=[a for a in packets[tid]['players'] if a['espnId']==pid and fold(a['name'])==fold(r['athlete_name'])]
 if len(candidates)!=1:continue
 a=candidates[0];p=totals.setdefault(tid,{}).setdefault(pid,dict(id=pid,name=a['name'],jersey=a['jersey'],position=a['position'],groups={}))
 group,fields=category_fields[r['category']];metrics=p['groups'].setdefault(group,[dict(label=label,value=0) for field,label in fields])
 for metric,(field,label) in zip(metrics,fields):
  try:metric['value']+=float(str(r[field]).replace(',',''))
  except (ValueError,TypeError):pass
 last[tid]=max(last.get(tid,''),games[gid])
for tid,ps in totals.items():
 if tid=='2633':continue
 packets[tid]['statistics']=dict(season=2026,capturedAt=now,lastCheckedAt=now,through=last[tid][:10],source='https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_cfb_player_box',players=list(ps.values()))
db.close()

index=[];byTeam={}
for team in inventory:
 p=packets[team['id']]; available=sum(bool(a['headshots']) for a in p['players'])
 byTeam[team['id']]=dict(name=team['name'],players=len(p['players']),available=available,missing=[dict(espnId=a['espnId'],name=a['name'],reason=a['imageStatus']) for a in p['players'] if not a['headshots']])
 index.extend(dict(**a,teamId=team['id'],teamName=team['name'],conference=team.get('conference','')) for a in p['players'])
coverage=dict(season=2026,capturedAt=now,teams=138,rosterEntries=len(index),uniqueAthletes=len(unique),available=sum(t['available'] for t in byTeam.values()),statisticsTeams=sum(bool(p.get('statistics')) for p in packets.values()),byTeam=byTeam,errors=errors)
outputs={**{f'players-{k}.json':p for k,p in packets.items()},'players-index.json':dict(season=2026,capturedAt=now,players=index),'players-coverage.json':coverage}
for name,p in outputs.items():
 path=root/name;tmp=path.with_suffix('.new');tmp.write_text(json.dumps(p,separators=(',',':')));os.chmod(tmp,0o640);tmp.replace(path)
print(json.dumps({k:v for k,v in coverage.items() if k!='byTeam'}),flush=True)
