export type SearchPlayer={espnId:string;name:string;headshots?:string[];imageStatus?:string;jersey:string|null;position:string|null;teamId:string;teamName:string;conference:string};
const fold=(value:string)=>value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export function searchPlayers(players:SearchPlayer[],query:string,team:string,offset=0){
 const terms=fold(query.trim().slice(0,80)).split(/\s+/).filter(Boolean);
 if(!team&&query.trim().length<2)return {items:[],total:0};
 const matches=players.filter(p=>(!team||p.teamId===team)&&terms.every(t=>fold(p.name+' '+p.position+' '+p.teamName).includes(t))).sort((a,b)=>a.name.localeCompare(b.name)||a.teamName.localeCompare(b.teamName)||a.espnId.localeCompare(b.espnId));
 const start=Number.isInteger(offset)&&offset>=0?offset:0;return {items:matches.slice(start,start+40),total:matches.length};
}
