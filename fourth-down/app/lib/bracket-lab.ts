export function importField(teams: readonly {id:string;seed:number}[], allowed: ReadonlySet<string>) {
  const seen = new Set<string>();
  return Array.from({length:12},(_,index)=>{
    const team = teams.find(row=>row.seed===index+1 && allowed.has(row.id) && !seen.has(row.id));
    if (!team) return '';
    seen.add(team.id);
    return team.id;
  });
}

export function placeTeam(seeds: readonly string[], slot: number, team: string) {
  if (!Number.isInteger(slot) || slot<0 || slot>=seeds.length) return [...seeds];
  const next = [...seeds];
  const previous = team ? seeds.indexOf(team) : -1;
  if (previous>=0) next[previous] = seeds[slot];
  next[slot] = team;
  return next;
}

export function bracketLabPreview(env = process.env) {
  return env.VERCEL_ENV==='preview' && env.VERCEL_GIT_COMMIT_REF==='codex/cfp-bracket-lab-phase1';
}
