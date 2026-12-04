import {playerSnapshot} from '../../../lib/players-reader';
export const dynamic='force-dynamic';
export async function GET(){const p=await playerSnapshot('coverage');return p?Response.json(p,{headers:{'Cache-Control':'public, s-maxage=900, stale-while-revalidate=3600'}}):Response.json({available:false},{status:503});}
