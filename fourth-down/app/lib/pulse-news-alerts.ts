import {createHash} from 'node:crypto';
import type {AlertEvent} from './alerts.ts';
import {newsStoryPath, type NewsItem, type NewsPacket} from './news-pulse.ts';
import type {OfficialAvailability} from './sec-availability.ts';
import type {PulseNewsType} from './pulse-news-preferences.ts';

const WINDOW = 2 * 3600_000;
const REPORTERS = new Set(['espn-ncf', 'yahoo-cfb', 'fox-cfb', 'ncaa-fbs', 'cbs-cfb', 'nbc-cfb']);
const SPECULATION = /\b(could|might|may|rumor|rumour|expected to|preview|prediction|what if|what we know|latest on|injury report)\b|\?/i;
const RECRUITING = /\b(transfer portal|recruit(?:ing)?|decommit(?:s|ted)?|signing day|five-star|four-star)\b/i;
const NAME = "[A-Z][A-Za-z.'’’-]+(?: [A-Z][A-Za-z.'’’-]+){1,2}";
const INJURY = /\b(injur(?:y|ed|ies)|concussion|surgery|torn|ACL|MCL|ankle|hamstring|shoulder)\b/i;
const PLAYER_STATUS = new RegExp(
  "("+NAME+") (?:is |has been )?(suffers season-ending injury|(?:is )?out for (?:the )?season|ruled out|out (?:for (?:the )?game|against|vs)|will miss|to miss|listed (?:as )?(?:out|doubtful|questionable)|cleared to play|available to play)\\b"
);
const COACH_CHANGE = new RegExp(
  "\\b(fires|dismisses|hires|names) ("+NAME+")|("+NAME+") (?:has )?(resigns|steps down|retires)\\b"
);
const ROSTER_CHANGE = new RegExp("("+NAME+") (suspended indefinitely|dismissed from (?:the )?team|declares for (?:the )?NFL draft)\\b");
const PORTAL_CHANGE = new RegExp("("+NAME+") (enters (?:the )?transfer portal|commits to|decommits from|signs with)\\b");
const NATIONAL = [
  {subject:'cfp-format',pattern:/\b(?:college football playoff|CFP)\b.*\b(?:approves|adopts|votes to expand|announces new format)\b/i},
  {subject:'ncaa-eligibility',pattern:/\bNCAA\b.*\b(?:approves|adopts|changes)\b.*\beligibility\b/i},
  {subject:'football-rules',pattern:/\bNCAA\b.*\b(?:approves|adopts)\b.*\b(?:college )?football rules?\b/i},
];
const statusKey = (status: string) => {
  if (/season/.test(status)) return 'season-out';
  if (/questionable|game time decision/.test(status)) return 'questionable';
  if (/doubtful/.test(status)) return 'doubtful';
  if (/cleared|available/.test(status)) return 'available';
  return 'out';
};
export const pulsePersonKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '');
const digest = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 24);

export function pulseNewsEvents(packet: NewsPacket, now: number, official: OfficialAvailability[] = [], significantPlayers: ReadonlySet<string> = new Set(), previous: OfficialAvailability[] = []): AlertEvent[] {
  const events = new Map<string, AlertEvent>();
  const officialPlayers = new Map(official.map(row=>[row.teamId+':'+pulsePersonKey(row.player),row]));
  const add = (type: PulseNewsType, subject: string, status: string, teamIds: string[], title: string, body: string, url: string, at: number) => {
    if (!Number.isFinite(at) || at > now || at <= now-WINDOW) return;
    const id = 'pulse-news:'+digest(JSON.stringify([type,teamIds,subject,status]));
    const old = events.get(id);
    if (!old || (url.startsWith('/team/') && !old.url.startsWith('/team/')) ||
        (url.startsWith('/team/')===old.url.startsWith('/team/') && at < old.observedAt)) events.set(id,{id,types:[type],teamIds,title,body,url,observedAt:at,expiresAt:at+WINDOW});
  };
  const previouslyUnavailable = new Set(previous.filter(row=>row.status!=='available')
    .map(row=>row.matchup+':'+row.teamId+':'+pulsePersonKey(row.player)));
  for (const row of official) {
    const name = pulsePersonKey(row.player);
    if (!significantPlayers.has(row.teamId+':'+name)) continue;
    if (row.status==='available' && !previouslyUnavailable.has(row.matchup+':'+row.teamId+':'+name)) continue;
    add('newsAvailability',name,statusKey(row.status),[row.teamId],row.player+' · '+row.status,
      'Official SEC game availability','/team/'+row.teamId+'#availability',row.publishedAt);
  }

  if (packet.mode !== 'live' && packet.mode !== 'captured') return [...events.values()];
  for (const item of packet.items) {
    if (!REPORTERS.has(item.sourceId) || item.fixture || item.privateReview || item.state==='conflicted' ||
        item.state==='retracted' || item.kind!=='news' || item.contentEvidence?.resourceType!=='article' || !item.publishedAt) continue;
    const at = Date.parse(item.publishedAt);
    if (!Number.isFinite(at) || at > now || at <= now-WINDOW) continue;
    const headline = item.title.replace(/^(?:sources?|report|breaking):\s*/i,'').replace(/[‘’]/g,"'");
    if (SPECULATION.test(headline)) continue;
    const namedOfficial = official.find(row=>item.teamIds.includes(row.teamId) && pulsePersonKey(headline).includes(pulsePersonKey(row.player)));
    const teamIds = item.teamIds.length===1 ? item.teamIds : namedOfficial ? [namedOfficial.teamId] : item.teamIds;
    const location = newsStoryPath(item);
    const cite = (kind: string) => kind+' · '+(item.sourceId==='yahoo-cfb'?(item.credit||item.sourceName):item.sourceName);
    const player = PLAYER_STATUS.exec(headline);
    const reportedAvailability = !!player && (!/will miss|to miss/.test(player[2]) || INJURY.test(headline) ||
      /\b(game|weeks?|season|opener|matchup|vs\.?|against)\b/i.test(headline));
    const roster = ROSTER_CHANGE.exec(headline);
    const portal = PORTAL_CHANGE.exec(headline);
    const coach = COACH_CHANGE.exec(headline);
    if (RECRUITING.test(headline) || portal) {
      if (portal && teamIds.length === 1) add('newsRecruiting',person(portal[1],item),pulsePersonKey(portal[2]),teamIds,item.title,cite('Recruiting or portal report'),location,at);
    } else if (player && reportedAvailability && teamIds.length === 1) {
      const name = namedOfficial ? pulsePersonKey(namedOfficial.player) : person(player[1],item);
      const report = officialPlayers.get(teamIds[0]+':'+name);
      if (report && report.publishedAt >= at-12*3600_000 && statusKey(player[2])!=='season-out' &&
          (statusKey(report.status)===statusKey(player[2]) || report.publishedAt>=at)) {
        const reportStatus = statusKey(report.status);
        if (reportStatus!=='available' || report.publishedAt>=at) {
          add('newsAvailability',name,reportStatus,teamIds,report.player+' · '+report.status,
            INJURY.test(headline)?'Official SEC availability · injury reported by '+item.sourceName:'Official SEC game availability','/team/'+report.teamId+'#availability',Math.max(at,report.publishedAt));
          continue;
        }
      }
      add('newsAvailability',name,statusKey(player[2]),teamIds,item.title,cite('Reported player availability'),location,at);
    } else if (roster && teamIds.length === 1) {
      add('newsTeam',person(roster[1],item),pulsePersonKey(roster[2]),teamIds,item.title,cite('Reported roster change'),location,at);
    } else if (coach && teamIds.length === 1 && /\b(coach|coordinator)\b/i.test(headline)) {
      const action = coach[1]||coach[4];
      const status = /fires|dismisses/.test(action)?'fired':/hires|names/.test(action)?'hired':'departed';
      add('newsTeam',person(coach[2]||coach[3],item),status,teamIds,item.title,cite('Reported coaching change'),location,at);
    } else {
      const national = NATIONAL.find(topic=>topic.pattern.test(headline));
      if (national) add('newsNational',national.subject,'announcement',[],item.title,cite('National report'),location,at);
    }
  }
  return [...events.values()].sort((a,b)=>b.observedAt-a.observedAt).slice(0,12);
}

function person(name: string, item: NewsItem) {
  // The headline can prefix the name with a school, rank, or position label.
  // Matching the final name pair also aligns typical syndicated rewrites.
  const school = item.matchEvidence.find(e=>/^Unambiguous (?:team|program) name: /.test(e))?.split(': ')[1];
  if (school && name.toLowerCase().startsWith(school.toLowerCase()+' ')) name = name.slice(school.length+1);
  return pulsePersonKey(name.split(' ').slice(/ (?:Jr\.?|Sr\.?|III|IV)$/.test(name)?-3:-2).join(' '));
}
