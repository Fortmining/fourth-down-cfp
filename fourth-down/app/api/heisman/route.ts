import {NextResponse} from 'next/server';
import {contenderSchedules} from '../../lib/heisman-schedule';
import {heismanRace} from '../../lib/insights-reader';
export async function GET(request:Request){const packet=await heismanRace(),edition=new URL(request.url).searchParams.get('edition'),selected=edition?packet.snapshots.find(s=>s.asOf===edition):packet.latest;if(!selected)return NextResponse.json({error:'Unknown weekly edition'},{status:404});return NextResponse.json({...packet,snapshots:packet.snapshots.map(s=>({asOf:s.asOf,through:s.through})),latest:!edition||selected.asOf===packet.latest.asOf?{...selected,contenders:await contenderSchedules(selected.contenders)}:selected},{headers:{'Cache-Control':'public, s-maxage=3600, stale-while-revalidate=300'}});}
