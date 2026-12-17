export function cacheFailure(status:number,error:unknown){
 const message=typeof error==='string'?error:'';
 const reason=status===401||/wrongpass|unauthorized|unauthenticated|invalid (password|token)/i.test(message)?'authentication rejected':/noperm|readonly|read.only|permission|not allowed/i.test(message)?'command permission denied':status===429||/quota|limit exceeded|too many/i.test(message)?'service quota reached':status===404?'service endpoint not found':'command rejected';
 return `Private odds cache unavailable (HTTP ${status}: ${reason})`;
}
export async function oddsRedis(...command:(string|number)[]){const url=process.env.ODDS_PILOT_REDIS_URL,token=process.env.ODDS_PILOT_REDIS_TOKEN;
 if(!url||!token)throw Error('Private odds requires the existing Redis cache');
 try{if(new URL(url).protocol!=='https:')throw Error();}catch{throw Error('Private odds cache requires an HTTPS REST URL');}
 if(/[\r\n]/.test(token))throw Error('Private odds cache token contains a line break');
 let r:Response;
 try{r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(command),cache:'no-store',signal:AbortSignal.timeout(4000)});}catch(error){throw Error(error instanceof Error&&error.name==='TimeoutError'?'Private odds cache connection timed out':'Private odds cache connection failed');}
 const body=await r.json().catch(()=>null);if(!r.ok||!body||body.error)throw Error(cacheFailure(r.status,body?.error));return body.result;
}
