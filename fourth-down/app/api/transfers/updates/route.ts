import {portalUpdates} from '../../../lib/portal-stream-service';

export const dynamic='force-dynamic';
export async function GET(){
  try{
    const updates=await portalUpdates();
    return Response.json(updates,{headers:{'Cache-Control':'public, max-age=30, s-maxage=60'}});
  }catch{
    return Response.json({available:false},{status:503,headers:{'Cache-Control':'no-store'}});
  }
}
