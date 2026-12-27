import {decodeTeamView} from './cfbd-team-view.ts';

// A Preview with no private reader may read the same sanitized summary that
// production already serves to anonymous visitors. No credentials are sent.
const ORIGIN='https://fourth-down-cfp.vercel.app';
export const previewPublicRead=(env:Record<string,string|undefined>=process.env)=>
  env.VERCEL_ENV==='preview'&&env.PULSE_CFBD_READ===undefined;

export async function readPublicTeam(team:string,request:typeof fetch=fetch) {
  try{
    const res=await request(ORIGIN+'/api/news-pulse/intelligence/'+encodeURIComponent(team),
      {redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
    if(!res.ok)return {view:null,stale:false};
    const body=await res.text();
    if(body.length>32*1024)return {view:null,stale:false};
    const packet=JSON.parse(body);
    const view=packet?.view?decodeTeamView(JSON.stringify(packet.view),team):null;
    return {view,stale:packet?.stale===true,
      lastSuccessfulRefresh:typeof packet?.lastSuccessfulRefresh==='string'?packet.lastSuccessfulRefresh:undefined};
  }catch{return {view:null,stale:false};}
}
