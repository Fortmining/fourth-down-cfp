import {positionMoves} from '../lib/portal-national';

export default function PositionMoves({incoming,outgoing,totalIn,totalOut}:{incoming:{position:string}[];outgoing:{position:string}[];totalIn:number;totalOut:number}){
  const partial=incoming.length<totalIn||outgoing.length<totalOut,net=totalIn-totalOut;
  return <div className="portalImpact">
    <p><b>Turnover:</b> {totalIn} in · {totalOut} out · net {net>0?'+':''}{net} (provider counts)</p>
    <p className="personnelPreviewNote">Moves by position from {incoming.length} of {totalIn} arrivals and {outgoing.length} of {totalOut} departures listed{partial?', so position totals are partial':''}. This counts movement; it does not rate players or roster quality.</p>
    <ul>{positionMoves(incoming,outgoing).map(r=><li key={r.position}>{r.position}: {r.incoming} in · {r.outgoing} out</li>)}</ul>
  </div>;
}
