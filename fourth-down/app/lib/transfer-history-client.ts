// Browser-safe types and page assembly.
export const HISTORY_PAGE=100;
export type HistoryCycle={year:number;revision:number;observedAt:number;inLatest:boolean;source:string;incoming:number;outgoing:number};
export type HistoryRecord={year:number;direction:'incoming'|'outgoing';name:string;position:string;origin:string;destination:string;date:string;withdrawn?:true};
export type HistoryPage={version:1;team:string;edition:string;page:number;pages:number;total:number;cycles:HistoryCycle[];records:HistoryRecord[]};
export type TransferHistory={team:string;edition:string;cycles:HistoryCycle[];records:HistoryRecord[]};

/** All pages of one edition, or null. A publication between pages is never mixed. */
export async function loadTransferHistory(team:string,read:(team:string,page:number)=>Promise<HistoryPage|null>,until=Infinity):Promise<TransferHistory|null> {
  const first=await read(team,1);
  if(!first||first.team!==team||first.page!==1||first.pages<1||first.pages>240)return null;
  const records=[...first.records];
  for(let page=2;page<=first.pages;page++){
    const next=Date.now()<until?await read(team,page):null;
    if(!next||next.team!==team||next.page!==page||next.total!==first.total||next.edition!==first.edition||next.pages!==first.pages)return null;
    records.push(...next.records);
  }
  if(records.length!==first.total)return null;
  return {team,edition:first.edition,cycles:first.cycles,records};
}
