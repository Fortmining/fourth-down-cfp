// Match CT260's UTC December rollover. A year can be selectable before the
// first player is published. The data inside each year keeps its source year.
export function portalYear(now=Date.now()){
  const date=new Date(now);
  return date.getUTCFullYear()+Number(date.getUTCMonth()===11);
}

export function recruitingYear(now=Date.now()){
  const date=new Date(now);
  return date.getUTCFullYear()+Number(date.getUTCMonth()>=7);
}
