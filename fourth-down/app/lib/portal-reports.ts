// Reviewed editorial snapshots, scoped to a program and a cycle. No inference from
// absence on a roster. The date is the review date, not an athlete's announcement date.
export type Credit = {publisher:string; url:string};
export type Report = {name:string; position:string; yearInSchool:string; height:string; pounds:number; jersey:number; source:Credit; bio?:string};
export type Review = {
  team:string; year:number; asOf:string; roster:string; reports:Report[];
  draft:{name:string; source:Credit}[]; signees?:{count:number; source:Credit};
};

const roundup = {publisher:'All for Tennessee',url:'https://allfortennessee.com/tennessee-football-2027-transfer-portal-tracker-multiple-vols-announce-theyre-out'};
const ginther = {publisher:'Rocky Top Insider',url:'https://www.rockytopinsider.com/2026/12/26/tennessee-football-offensive-lineman-gage-ginther-reportedly-entering-transfer-portal-after-three-years-with-vols/'};
const vols: [string,string,string,string,number,number,Credit?,string?][] = [
  ['Daevin Hobbs','DL','Senior','6′4″',290,5],
  ['Chaz Coleman','EDGE','Sophomore','6′4″',246,90,{publisher:'On3',url:'https://www.on3.com/teams/tennessee-volunteers/news/chaz-coleman-transfer-portal-tennessee-football-stats-vols-roster-2027/'},'https://utsports.com/sports/football/roster/chaz-coleman/22929'],
  ['Travis Smith Jr.','WR','Sophomore','6′3″',215,1],
  ['Ethan Utley','DL','Sophomore','6′4″',288,17],
  ['Christian Gass','DL','Sophomore','6′3″',245,44],
  ['Tre Poteat III','DB','Sophomore','6′0″',192,3],
  ['Tim Merritt','DB','Sophomore','6′1″',194,25],
  ['Jordan Burns','LB','Junior','6′1″',227,11],
  ['Jadon Perlotte','LB','Sophomore','6′3″',215,27],
  ['Cole Harrison','TE','Junior','6′5″',241,80],
  ['Sidney Walton','DB','Sophomore','6′1″',197,23],
  ['Jeremias Heard','OL','Junior','6′8″',335,51],
  ['Gage Ginther','OL','Junior','6′5″',310,78,ginther],
];
export const reviews: Review[] = [{
  team:'2633', year:2027, asOf:'2026-12-27', roster:'https://utsports.com/sports/football/roster/2026',
  reports:vols.map(([name,position,yearInSchool,height,pounds,jersey,source=roundup,bio])=>({name,position,yearInSchool,height,pounds,jersey,source,bio})),
  draft:[{name:'Qua Moss',source:{publisher:'Yahoo Sports',url:'https://sports.yahoo.com/nfl/articles/tennessee-db-qua-moss-declares-193440699.html'}}],
  signees:{count:21,source:{publisher:'Yahoo Sports',url:'https://sports.yahoo.com/college-football/articles/meet-tennessee-footballs-players-2027-191959336.html'}},
}];
