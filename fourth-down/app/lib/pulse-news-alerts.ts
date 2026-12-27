import {pulseSource} from './pulse-source-registry.ts';
import {matchFbsPrograms} from './pulse-teams.ts';
import {createHash} from 'node:crypto';
import type {AlertEvent} from './alerts.ts';
import {newsStoryPath, type NewsItem, type NewsPacket} from './news-pulse.ts';
import type {OfficialAvailability} from './sec-availability.ts';
import type {PulseNewsType} from './pulse-news-preferences.ts';

const WINDOW = 2 * 3600_000;
const AWARD_WINDOW = 48 * 3600_000;
const AWARD = /\b(?:coach|player|newcomer|freshman|defensive|offensive) of the (?:year|week)\b|\b(?:all[ -](?:sec|acc|big ten|big 12|conference|american)|heisman|(?:award|trophy) (?:winner|finalist|semifinalist)|(?:wins?|earns?|receives?|named|tabbed).*(?:award|honou?r))\b/i;
const AWARD_CONFIRMATION = /\b(?:named|tabbed|wins?|earns?|receives?|announced|selected|honou?red|finalists?|semifinalists?|selections?|teams? announced)\b/i;
const REPORTERS = new Set(['espn-ncf', 'yahoo-cfb', 'fox-cfb', 'ncaa-fbs', 'cbs-cfb', 'nbc-cfb']);
const SPECULATION = /\b(could|might|may|rumor|rumour|expected to|target(?:s|ing)?|closing in|preview|prediction|what if|what we know|latest on|injury report)\b|\?/i;
const RECRUITING = /\b(transfer portal|recruit(?:ing)?|decommit(?:s|ted)?|signing day|five-star|four-star)\b/i;
const NAME = "[A-Z][A-Za-z.'’’-]+(?: [A-Z][A-Za-z.'’’-]+){1,2}";
const INJURY = /\b(injur(?:y|ed|ies)|concussion|surgery|torn|ACL|MCL|ankle|hamstring|shoulder)\b/i;
const PLAYER_STATUS = new RegExp(
  "("+NAME+") (?:is |has been )?(suffers season-ending injury|(?:is )?out for (?:the )?season|ruled out|out (?:for (?:the )?game|against|vs)|will miss|to miss|listed (?:as )?(?:out|doubtful|questionable)|cleared to play|available to play)\\b"
);

type CoachingChange = {teamIds:string[];subject:string;status:string;national:boolean};
function coachingChange(headline:string): CoachingChange | null {
 const normalized=headline.replace(/&#(?:0*39|x27);|&apos;/gi,"'").replace(/\bfinds its new (?:football )?coach with hiring of\b/i,'hires');
 const action=/\b(fires?|dismisses|hires?|names|appoints|promotes|moves)\b/i.exec(normalized);
 if (!action) {
  const departure=/\b([A-Z][A-Za-z.'-]+(?: [A-Z][A-Za-z.'-]+){0,2}) (?:has )?(resigns|steps down|retires)\b/.exec(normalized);
  const teams=matchFbsPrograms(normalized,[],true).teamIds;
  if(!departure||teams.length!==1||!/\b(coach|coordinator)\b/i.test(normalized))return null;
  return {teamIds:teams,subject:'coach:'+pulsePersonKey(departure[1].split(' ').at(-1)!),status:'departed',national:!/\b(coordinator|assistant)\b/i.test(normalized)};
 }
 const prefix=normalized.slice(0,action.index).trim();
 // Do not guess an employer from a trailing destination or a second school.
 const teamIds=matchFbsPrograms(prefix,[],true).teamIds;
 if (!teamIds.length && /^Cal(?:\s|$)/.test(prefix)) teamIds.push('25');
 if (teamIds.length!==1) return null;
 const tail=normalized.slice(action.index+action[0].length).trim();
 const name=/^(?:(?:ex-)?[A-Z][A-Za-z&.]+(?: [A-Z][A-Za-z&.]+)*'s )?(?:(?:GM|head coach|coach) )?([A-Z][A-Za-z.'-]+(?: [A-Z][A-Za-z.'-]+){0,2})(?=\s|,|$)/.exec(tail.replace(/^(?:ex-)?[A-Z][A-Za-z&.]+(?: [A-Z][A-Za-z&.]+)* (?:coach|coordinator) /,''));
 if (!name) return null;
 if(!/\b(coach|coordinator|OC|DC)\b/i.test(headline)&&!/^fires?$/i.test(action[0]))return null;
 const promotion=/^(promotes|moves)$/i.test(action[0]);
 if (promotion&&!/\b(?:head coach|coordinator)\b/i.test(tail)) return null;
 // Avoid college administrators, non-coaching hires, opinion and renewals.
 if (/\b(AD|athletic director|president|basketball|baseball)\b/i.test(normalized)) return null;
 const status=/^(fires?|dismisses)$/i.test(action[0])?'fired':'hired';
 const national=!/\b(coordinator|OC|DC|assistant|position coach)\b/i.test(tail);
 return {teamIds,subject:'coach:'+pulsePersonKey(name[1].split(' ').filter(word=>!['To','As','After','For','Is'].includes(word)).at(-1)!),status,national};
}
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

export type PulseClassification = {input:number;rejected:Record<string,number>;events:number};
export function pulseNewsEvents(packet: NewsPacket, now: number, official: OfficialAvailability[] = [], significantPlayers: ReadonlySet<string> = new Set(), previous: OfficialAvailability[] = [], diagnostics?:PulseClassification, portalManaged=false): AlertEvent[] {
  const events = new Map<string, AlertEvent>();
  const reject=(reason:string)=>{if(diagnostics)diagnostics.rejected[reason]=(diagnostics.rejected[reason]||0)+1;};
  if(diagnostics){diagnostics.input=packet.items.length;diagnostics.events=0;diagnostics.rejected={};}
  const officialPlayers = new Map(official.map(row=>[row.teamId+':'+pulsePersonKey(row.player),row]));
  const add = (type: PulseNewsType, subject: string, status: string, teamIds: string[], title: string, body: string, url: string, at: number) => {
    const lifetime=subject.startsWith('honor:')?AWARD_WINDOW:WINDOW;
    if (!Number.isFinite(at) || at > now || at <= now-lifetime) return;
    const id = 'pulse-news:'+digest(JSON.stringify([type,teamIds,subject,status]));
    const old = events.get(id);
    if (!old || (url.startsWith('/team/') && !old.url.startsWith('/team/')) ||
        (url.startsWith('/team/')===old.url.startsWith('/team/') && at < old.observedAt)) events.set(id,{id,types:[type],teamIds,title,body,url,observedAt:at,expiresAt:at+lifetime});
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
    if ((!REPORTERS.has(item.sourceId) && !item.sourceId.startsWith('official-')) || (item.sourceId.startsWith('official-') && !pulseSource(item.sourceId)?.connected) || item.fixture || item.privateReview || item.state==='conflicted' ||
        item.state==='retracted' || item.kind!=='news' || item.contentEvidence?.resourceType!=='article' || !item.publishedAt){reject('source-or-content-gate');continue;}
    const at = Date.parse(item.publishedAt);
    if (!Number.isFinite(at) || at > now || at <= now-(AWARD.test(item.title)?AWARD_WINDOW:WINDOW)){reject('outside-news-window');continue;}
    const headline = item.title.replace(/^(?:sources?|report|breaking):\s*/i,'').replace(/[‘’]/g,"'");
    if (SPECULATION.test(headline)){reject('speculation');continue;}
    const eventCount=events.size;
    const namedOfficial = official.find(row=>item.teamIds.includes(row.teamId) && pulsePersonKey(headline).includes(pulsePersonKey(row.player)));
    const teamIds = item.teamIds.length===1 ? item.teamIds : namedOfficial ? [namedOfficial.teamId] : item.teamIds;
    const location = newsStoryPath(item);
    const cite = (kind: string) => kind+' · '+(item.sourceId==='yahoo-cfb'?(item.credit||item.sourceName):item.sourceName);
    const player = PLAYER_STATUS.exec(headline);
    const reportedAvailability = !!player && (!/will miss|to miss/.test(player[2]) || INJURY.test(headline) ||
      /\b(game|weeks?|season|opener|matchup|vs\.?|against)\b/i.test(headline));
    const roster = ROSTER_CHANGE.exec(headline);
    const portal = PORTAL_CHANGE.exec(headline);
    const coach = coachingChange(headline);
    if (AWARD.test(headline) && AWARD_CONFIRMATION.test(headline)) {
      const national=/\bheisman\b|national.*(?:award|player|coach)|(?:maxwell|walter camp|bednarik|biletnikoff|doak walker|outland|thorpe|butkus|lombardi)\b/i.test(headline);
      const stage=/\bsemifinalists?\b/i.test(headline)?'semifinalist':/\bfinalists?\b/i.test(headline)?'finalist':'announced';
      // The canonical publisher URL survives feed corrections and repeat polling.
      // A combined announcement stays one notification, including All-Conference teams.
      const subject='honor:'+new Date(at).getUTCFullYear()+':'+digest(item.url);
      if(teamIds.length || national)add(national?'newsNational':'newsTeam',subject,stage,teamIds,item.title,cite('Confirmed award announcement'),location,at);
    } else if (RECRUITING.test(headline) || portal) {
      // Portal entries now require the same team + roster match as the tracker.
      // Keep commitments and signings on the existing recruiting path.
      if(portalManaged && portal && /^enters /i.test(portal[2]))continue;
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
    } else if (coach) {
      add('newsTeam',coach.subject,coach.status,coach.teamIds,item.title,cite('Reported coaching change'),location,at);
      // FBS head-coach changes are national breaking news. One event identity
      // coalesces national and followed-team opt-ins, without extra deliveries.
      if(coach.national) for(const event of events.values()) {
        if(event.teamIds[0]===coach.teamIds[0] && event.id==='pulse-news:'+digest(JSON.stringify(['newsTeam',coach.teamIds,coach.subject,coach.status]))) event.types=['newsTeam','newsNational'];
      }
    } else {
      if(teamIds.length && /\b(?:announces?|unveils?|confirms?|names?|extends?|renews?)\b/i.test(headline) && /\b(?:head coach|contract|stadium|bowl|conference move|football program|schedule|retirement|suspension)\b/i.test(headline))add('newsTeam','announcement:'+digest(item.url),'confirmed',teamIds,item.title,cite('Team announcement'),location,at);
      const national = NATIONAL.find(topic=>topic.pattern.test(headline));
      if (national) add('newsNational',national.subject,'announcement',[],item.title,cite('National report'),location,at);
    }
    if(events.size===eventCount)reject('duplicate-or-no-confirmed-change');
  }
  if(diagnostics)diagnostics.events=events.size;
  return [...events.values()].sort((a,b)=>b.observedAt-a.observedAt).slice(0,12);
}

function person(name: string, item: NewsItem) {
  // The headline can prefix the name with a school, rank, or position label.
  // Matching the final name pair also aligns typical syndicated rewrites.
  const school = item.matchEvidence.find(e=>/^Unambiguous (?:team|program) name: /.test(e))?.split(': ')[1];
  if (school && name.toLowerCase().startsWith(school.toLowerCase()+' ')) name = name.slice(school.length+1);
  return pulsePersonKey(name.split(' ').slice(/ (?:Jr\.?|Sr\.?|III|IV)$/.test(name)?-3:-2).join(' '));
}
