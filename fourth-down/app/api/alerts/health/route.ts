import {NextResponse} from 'next/server';
import {cronAuthorized,redis} from '../../../lib/push-store';
export const dynamic='force-dynamic';
// Existing scheduler/operations can probe this without scanning subscriptions or
// issuing a test push. Private device identifiers never leave this endpoint.
export async function GET(request:Request) {
 const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
 if(!cronAuthorized(request))return json({error:'Not authorized'},401);
 try{
  const [heartbeat,rawCheck,rawPulse]=await Promise.all([redis('GET','fd:v05:heartbeat'),redis('GET','fd:v05:last-check'),redis('GET','fd:pulse-news:v1:health')]);
  const now=Date.now(),check=JSON.parse(rawCheck||'null'),pulse=JSON.parse(rawPulse||'null');
  const scheduler=!!heartbeat&&now-Number(heartbeat)<360000;
  const classifier=!!pulse&&['ok','partial'].includes(pulse.status)&&now-Date.parse(pulse.at)<30*60000;
  const receiptGaps=check?.deliveryHealth?.length??0;
  const awaitingWorker=check?.pulseNews?.awaitingWorker??0;
  const healthy=!awaitingWorker&&scheduler&&classifier&&check?.diagnosticsHealthy===true&&!check?.failed&&!receiptGaps;
  return json({healthy,scheduler,classifier,receiptGaps,awaitingWorker,failed:check?.failed??null,lastCheckAt:check?.at??null,classifierAt:pulse?.at??null,lastSuccessfulNewsCheckAt:pulse?.lastSuccessAt??null,newsSources:pulse?.sources??[],classification:pulse?{input:pulse.input,rejected:pulse.rejected,events:pulse.events}:null,newsDelivery:check?.pulseNews??null,visibleBannerConfirmed:false},healthy?200:503);
 }catch{return json({healthy:false,error:'Health storage unavailable'},503);}
}
