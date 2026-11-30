import {pulseTeams,school} from './pulse-teams.ts';

export const secFootballReports = 'https://www.secsports.com/fbreports';
const PUBLIC_REPORT = 'https://app.hdintelligence.com/api/get-publish-public';
const MAX_BYTES = 16 * 1024 * 1024;
const teams = new Map(pulseTeams.filter(team=>team.conference==='Southeastern Conference')
  .map(team=>[school(team.name).toLowerCase(),team.id]));
// The SEC report provider uses school names without mascots.
teams.set('lsu','99');
const secTeamIds = new Set(teams.values());
export const hasSecAvailability = (teamId: string) => secTeamIds.has(teamId);

export type OfficialAvailability = {
  teamId: string;
  player: string;
  matchup: string;
  status: 'out'|'doubtful'|'questionable'|'available'|'game time decision';
  publishedAt: number;
};

export function parseSecAvailability(value: unknown, now: number): OfficialAvailability[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const latest = new Map<string, OfficialAvailability>();
  for (const [matchup,report] of Object.entries(value).slice(0,32)) {
    if (!/^\d+$/.test(matchup) || report?.conferenceTimeZone!=='CT' || !Array.isArray(report.games)) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(report.publishDate) || !/^\d{1,2}:\d{2}:\d{2}$/.test(report.postedTime)) continue;
    // Parse the conference wall clock independently of the worker's timezone.
    const time = Date.parse(report.publishDate+'T'+report.postedTime.padStart(8,'0')+'Z');
    if (!Number.isFinite(time)) continue;
    const zone = new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago', timeZoneName:'longOffset'})
      .formatToParts(time).find(part=>part.type==='timeZoneName')?.value.slice(3);
    const publishedAt = zone ? Date.parse(report.publishDate+'T'+report.postedTime.padStart(8,'0')+zone) : NaN;
    if (!Number.isFinite(publishedAt) || publishedAt > now || now-publishedAt > 4*86400_000) continue;
    for (const game of report.games.slice(0,2)) {
      const teamId = teams.get(String(game?.teamName).toLowerCase());
      if (!teamId || !Array.isArray(game.rows)) continue;
      for (const row of game.rows.slice(0,150)) {
        if (row?.exemptStatus!=='NonExempt' || typeof row.name!=='string' || typeof row.status!=='string') continue;
        const player = /^[A-Z/]+ #\d{1,3} (.{3,80})$/.exec(row.name)?.[1];
        const status = row.status.toLowerCase();
        if (!player || !isStatus(status)) continue;
        const key = teamId+':'+player;
        if ((latest.get(key)?.publishedAt??0) < publishedAt) latest.set(key,{teamId,player,matchup,status,publishedAt});
      }
    }
  }
  return [...latest.values()];
}

function isStatus(value: string): value is OfficialAvailability['status'] {
  return ['out','doubtful','questionable','available','game time decision'].includes(value);
}

export async function readSecAvailability(now: number): Promise<OfficialAvailability[]> {
  const response = await fetch(PUBLIC_REPORT,{
    method:'POST', redirect:'error', cache:'no-store',
    headers:{'Content-Type':'application/json','Accept':'application/json'},
    body:JSON.stringify({sport:'Football',organization:'SEC',conference:'SEC'}),
    signal:AbortSignal.timeout(3500),
  });
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('application/json') ||
      Number(response.headers.get('content-length')) > MAX_BYTES) {
    await response.body?.cancel();
    throw Error('SEC availability unavailable');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, data = '';
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > MAX_BYTES) throw Error('SEC availability response exceeds size limit');
      data += decoder.decode(next.value,{stream:true});
    }
    return parseSecAvailability(JSON.parse(data+decoder.decode()),now);
  } finally {
    await reader.cancel();
  }
}
