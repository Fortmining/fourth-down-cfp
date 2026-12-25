import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {unstable_cache} from 'next/cache';
import {decodeTeamView} from './cfbd-team-view';
import {readHttpTeam} from './cfbd-http-reader';
import {previewPublicRead,readPublicTeam} from './public-team-view';

async function readTeam(team:string) {
  const dir=process.env.PULSE_CFBD_VIEWS_DIR;
  let text:string;
  if (dir && !process.env.VERCEL) {
    text=await readFile(join(dir,team+'.json'),'utf8');
  } else {
    if(process.env.PULSE_CFBD_READ!=='approved-v1')return null;
    const base=new URL(process.env.PULSE_CFBD_REDIS_URL||'');
    const token=process.env.PULSE_CFBD_REDIS_READ_TOKEN;
    for(const configured of [process.env.UPSTASH_REDIS_REST_URL,process.env.KV_REST_API_URL]){
      if(configured&&new URL(configured).hostname===base.hostname)return null;
    }
    if(!token||base.protocol!=='https:'||!base.hostname.endsWith('.upstash.io')||base.pathname!=='/'||
       base.port||base.username||base.password||base.search||base.hash)return null;
    const res=await fetch(base,{method:'POST',body:JSON.stringify(['GET','fd:{cfbd-views-v1}:team:'+team]),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},redirect:'error',
      cache:'no-store',signal:AbortSignal.timeout(4000)});
    if(!res.ok)throw Error('Mirror unavailable');
    const body=await res.json();
    if(body.error)throw Error('Mirror unavailable');
    if(typeof body.result!=='string')return null;
    text=body.result;
  }
  return decodeTeamView(text,team);
}
const cached=unstable_cache(async (team:string)=>{
  try{return await readTeam(team);}catch{return null;}
},['cfbd-team-display-v1'],{revalidate:21600});

export type TeamViewResult={view:ReturnType<typeof decodeTeamView>;stale:boolean;lastSuccessfulRefresh?:string};

/** One resolution order for the team route and the national portal. */
export async function loadTeamView(team:string):Promise<TeamViewResult> {
  if(process.env.PULSE_CFBD_READ==='cloudflare-v1')return readHttpTeam(team);
  if(previewPublicRead())return readPublicTeam(team);
  return {view:await cached(team),stale:false};
}

// The Redis mirror is command-metered, so a 138-team fan-out never uses it.
export const nationalReadAllowed=()=>process.env.PULSE_CFBD_READ==='cloudflare-v1'||previewPublicRead()
  ||Boolean(process.env.PULSE_CFBD_VIEWS_DIR&&!process.env.VERCEL);
