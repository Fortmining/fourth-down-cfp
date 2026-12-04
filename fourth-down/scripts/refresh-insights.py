"""Free weekly refresh on the existing private host. Conditional public downloads;
no CFBD credits, API keys, Redis quota or additional external services.
"""
import pathlib,urllib.request,urllib.error,concurrent.futures,sys,subprocess,os,json,hashlib
root=pathlib.Path(sys.argv[1]);data=root/'data';work=root/'work';data.mkdir(parents=True,exist_ok=True)
sets={'cfbfastR_cfb_pbp':'play_by_play','espn_cfb_schedules':'cfb_schedule','cfb_team_talent':'cfb_team_talent','espn_cfb_player_box':'player_box'}
def get(task):
 tag,prefix,year=task;name=f'{prefix}_{year}.parquet';target=data/name
 if year<2026 and target.exists():return
 url=f'https://github.com/sportsdataverse/sportsdataverse-data/releases/download/{tag}/{name}'
 headers={'User-Agent':'FourthDownInsights/1.0'};etag=target.with_suffix('.etag')
 if target.exists() and etag.exists():headers['If-None-Match']=etag.read_text()
 try:
  with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=90) as r:
   tmp=target.with_suffix('.download');size=0
   with tmp.open('wb') as out:
    while chunk:=r.read(1024*1024):
     size+=len(chunk)
     if size>180*1024*1024:raise ValueError('Dataset too large')
     out.write(chunk)
   if size<1000:raise ValueError('Empty dataset')
   tmp.replace(target)
   if r.headers.get('ETag'):etag.write_text(r.headers['ETag'])
 except urllib.error.HTTPError as e:
  if e.code!=304:raise
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:list(pool.map(get,[(tag,prefix,y) for tag,prefix in sets.items() for y in [2024,2025,2026]]))
for script in ['build-power-rankings.py','build-heisman-race.py']:
 print('Building '+script,flush=True)
 subprocess.run([sys.executable,str(pathlib.Path(__file__).with_name(script)),str(data),str(work)],check=True,env={**os.environ,'OPENBLAS_NUM_THREADS':'1','OMP_NUM_THREADS':'1'})
for name,kind in [('power-rankings-2026.json','power'),('heisman-race-2026.json','heisman')]:
 body=(work/'app/data'/name).read_bytes();p=json.loads(body)
 if len(body)>1024*1024 or p['season']!=2026 or not 1<=len(p['snapshots'])<=10:raise ValueError('Invalid output')
 print(json.dumps({'kind':kind,'generatedAt':p['generatedAt'],'through':p['latest']['through'],'bytes':len(body),'sha256':hashlib.sha256(body).hexdigest()}))
