import permissions from '../data/player-image-permissions.json' with {type:'json'};

export type ImagePermission={url:string;permissionUrl:string;rightsHolder:string;reviewedAt:string;attribution?:string;expiresAt?:string};
export type ImagePermissions=Record<string,ImagePermission>;
const grants:ImagePermissions=permissions.athletes;

// Same ESPN athlete-ID URL convention used by SportsDataverse sdvplot-js.
// Building a URL is not a permission grant. Never render it without a reviewed record.
export function espnHeadshotUrl(espnId:string):string|null {
 return /^[1-9]\d{0,11}$/.test(espnId)?`https://a.espncdn.com/i/headshots/college-football/players/full/${espnId}.png`:null;
}
function https(value:string){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}}
export function authorizedPlayerImage(espnId?:string,registry:ImagePermissions=grants,now=Date.now()):ImagePermission|null {
 if(!espnId||!espnHeadshotUrl(espnId)||!Object.hasOwn(registry,espnId))return null;
 const grant=registry[espnId];
 if(!https(grant.url)||!https(grant.permissionUrl)||!grant.rightsHolder?.trim()||!Number.isFinite(Date.parse(grant.reviewedAt))||Date.parse(grant.reviewedAt)>now)return null;
 if(grant.expiresAt&&(!Number.isFinite(Date.parse(grant.expiresAt))||Date.parse(grant.expiresAt)<=now))return null;
 // ESPN CDN entries must identify this exact athlete. Alternate authorized sources may use their own URLs.
 try{const u=new URL(grant.url);if(u.hostname.endsWith('espncdn.com')&&grant.url!==espnHeadshotUrl(espnId))return null;}catch{return null;}
 return grant;
}
export function playerImageSources(espnId?:string,logo?:string,registry:ImagePermissions=grants){
 const permission=authorizedPlayerImage(espnId,registry);
 return [...new Set([permission?.url,logo].filter((s):s is string=>!!s))];
}
