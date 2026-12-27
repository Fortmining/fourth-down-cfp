import {pulseTeams} from './pulse-teams.ts';

export const conferences = [
  ['Southeastern Conference','SEC'],['Big Ten Conference','Big Ten'],
  ['Big 12 Conference','Big 12'],['Atlantic Coast Conference','ACC'],
  ['Pac-12 Conference','Pac-12'],['Mountain West Conference','Mountain West'],
  ['Sun Belt - East','Sun Belt'],['Sun Belt - West','Sun Belt'],
  ['Mid-American Conference','MAC'],['American Conference','American'],
  ['Conference USA','C-USA'],['FBS Independents','Independents']
];
const labels=new Map(conferences.map(([name,label])=>[name,label]));
const accents: Record<string,string>={
  333:'b7193f',8:'be1641',2:'f26522',57:'f47621',61:'e22237',96:'2766cf',99:'ffd041',344:'952f54',
  142:'f3be30',201:'bc1833',145:'e1324b',2579:'ae243e',2633:'ff8200',245:'922e48',251:'d56122',238:'c5ad79',
  356:'f76323',84:'c6243c',2294:'ffcc36',120:'ee3345',127:'188475',130:'ffcb05',135:'a01b45',158:'ec302b',
  77:'8b4dc4',194:'df2235',2483:'179451',213:'4376a6',2509:'ceb888',164:'ef293e',26:'5c99ca',30:'b81b29',264:'7744a5',275:'d21e34',
  9:'b53655',12:'b52c4d',239:'0b8562',252:'2468c7',2132:'ee354e',38:'cfb87c',248:'ea213c',66:'c62842',
  2305:'2966c8',2306:'8750bf',197:'ff7300',2628:'8548ba',2641:'ed323c',2116:'d9c393',254:'de2239',277:'eeb810',
  103:'a82b42',25:'f9c039',228:'fc6612',150:'3765b4',52:'a14254',59:'b7a16b',97:'d92039',2390:'ff6926',152:'dd1f2c',
  153:'75add8',221:'f2c438',2567:'dd3248',24:'bc373d',183:'f78a2f',258:'ef7537',259:'a32b51',154:'d7bb80',
  349:'c4aa68',2429:'088067',151:'9251d5',2226:'bb3547',235:'3380c9',2426:'b7a56e',249:'1f9e56',
  242:'507098',58:'0d9476',218:'cb2456',2655:'00a981',202:'3784bf',5:'148b73',2636:'f76d24',
  48:'2486b0',2229:'c2a562',55:'e72c43',338:'eeb434',2335:'cc2d47',2393:'367cc1',2623:'982440',166:'b32f47',2534:'f26a24',98:'ee3144',
  87:'ceb46e',41:'5075aa',2006:'c8ad75',2050:'df3243',189:'ee752e',2084:'2785bf',2117:'b02c49',2199:'219075',2309:'efbb32',
  113:'a53f58',193:'e43448',195:'25946b',16:'0c8966',2649:'eec144',2711:'c09b62',2005:'4094d3',62:'187a60',2440:'779abb',
  167:'c82951',2449:'0f9053',2459:'db1c49',23:'427ad4',2439:'e13144',2638:'f17b34',2751:'e6ac43',
  68:'276cd7',36:'207d56',278:'e62444',204:'fb7127',21:'ce2542',326:'a34355',328:'6b8ab1',265:'b0234a',
  2026:'edc244',324:'159e9d',290:'49739c',2247:'3373d4',256:'8b55bc',276:'18a354',295:'6096c9',
  2032:'e93b4d',309:'ed3f4e',2348:'2d69c4',6:'ea293d',2572:'eaba39',2653:'b1324c',2433:'a83b44'
};
const multiWord=/ (?:Blue Devils|Golden Bears|Thundering Herd|Rainbow Warriors|Scarlet Knights|Mean Green|Black Knights|Golden Hurricane|Green Wave|Demon Deacons|Tar Heels|Yellow Jackets|Red Raiders|Sun Devils|Horned Frogs|Golden Gophers|Nittany Lions|Blue Raiders|Blue Hens|Fighting Irish|Golden Flashes|Wolf Pack|Crimson Tide|Fighting Illini|Red Wolves|Ragin' Cajuns|Golden Eagles|\S+)$/;
export const teamsByLeague=pulseTeams.map(team=>{
  const nickname=team.name.match(multiWord)?.[0]?.trim()??'';
  const school=nickname?team.name.slice(0,-nickname.length-1):team.name;
  return {...team,school,nickname,league:labels.get(team.conference)??team.conference,accent:'#'+(accents[team.id]||'54749f')};
}).sort((a,b)=>a.school.localeCompare(b.school));
export const leagues=[...new Set([...labels.values(),...teamsByLeague.map(t=>t.league)])];
const fold=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'');
export function filterPrograms(text:string,league:string){
  const query=fold(text);
  return teamsByLeague.filter(t=>(!league||league===t.league)&&
    [t.name,t.conference,t.league].some(value=>fold(value).includes(query)));
}
