import { NextResponse } from 'next/server';
import { pushConfigured, redis } from '../../../lib/push-store';
export const dynamic='force-dynamic';
export async function GET() {
 let newsHealth:null|{lastSuccessAt?:string;at?:string;status?:string}=null;
 let ready=false;let deliveryVerifiedAt:null|string=null;let backgroundVerifiedAt:null|string=null;
 if(pushConfigured())try{const heartbeat=await redis('GET','fd:v05:heartbeat');ready=!!heartbeat&&Date.now()-Number(heartbeat)<360_000;newsHealth=JSON.parse(await redis('GET','fd:pulse-news:v1:health')||'null');const proof=await redis('GET','fd:v05:last-verified-delivery');deliveryVerifiedAt=proof?new Date(Number(proof)).toISOString():null;const background=await redis('GET','fd:v05:last-background-delivery');backgroundVerifiedAt=background?new Date(Number(background)).toISOString():null;}catch{}
 return NextResponse.json({available:ready,lastSuccessfulNewsCheckAt:newsHealth?.lastSuccessAt??null,newsCheckStatus:newsHealth?.status??null,deliveryVerifiedAt,backgroundVerifiedAt,publicKey:ready?process.env.VAPID_PUBLIC_KEY:null},{headers:{'Cache-Control':'no-store'}});
}
