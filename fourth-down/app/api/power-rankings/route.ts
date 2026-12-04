import {NextResponse} from 'next/server';
import {powerRankings} from '../../lib/insights-reader';
export async function GET(request:Request){const packet=await powerRankings(),edition=new URL(request.url).searchParams.get('edition'),selected=edition?packet.snapshots.find(s=>s.asOf===edition):packet.latest;if(!selected)return NextResponse.json({error:'Unknown weekly edition'},{status:404});return NextResponse.json({...packet,snapshots:packet.snapshots.map(s=>({asOf:s.asOf,through:s.through})),latest:selected},{headers:{'Cache-Control':'public, s-maxage=3600, stale-while-revalidate=300'}});}
