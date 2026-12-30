import type {AlertEvent} from './alerts.ts';

// Rankings remain useful while a phone is offline; live game invitations do not.
export function pushDeliveryPolicy(event: AlertEvent, now: number) {
 const ranking = event.types.includes('cfp');
 const maxTtl = ranking ? 86400 : event.id.startsWith('pulse-news:') ? 7200 : 300;
 const ttl = Math.min(maxTtl, Math.floor(((event.expiresAt ?? now+maxTtl*1000)-now)/1000));
 return {ttl, urgency: ranking || event.types.some(t=>['kickoff','scoring','halftime','final'].includes(t)) || event.id.startsWith('pulse-news:') ? 'high' as const : 'normal' as const};
}

// A timeout can mean accepted. Only an explicit transient rejection or a failure
// before the network send is safe to release for a bounded later attempt.
export function safePushRetry(stage: string, status?: number) {
 return stage === 'receipt-storage' || stage === 'provider-send' && (status === 429 || !!status && status >= 500 && status <= 599);
}

export type PendingPush = {id:string;eventId:string;key:string;at:number;checkAt:number;expiresAt:number;reported?:boolean;status?:string;event?:RetryAlert};
export function receiptHealth(outcome: string | null) {
 if (outcome === 'displayed') return 'complete';
 if (outcome === 'duplicate') return 'duplicate-unconfirmed';
 if (outcome === 'not-selected' || outcome === 'expired') return 'suppressed';
 return outcome === 'received' ? 'display-unconfirmed' : outcome === 'display-failed' || outcome === 'storage-failed' ? 'worker-failed' : 'receipt-missing';
}

export type RetryAlert = AlertEvent & {retryCount?:number;retryAt?:number};
export function pushRetryAt(error: unknown, now: number) {
 const value=(error as {headers?:Record<string,string>})?.headers?.['retry-after'];
 if(!value)return now;
 if(/^\d+$/.test(value))return now+Number(value)*1000;
 const at=Date.parse(value);return Number.isFinite(at)?Math.max(now,at):now;
}
