import NationalStats from '../components/NationalStats';import data from '../data/sports-analytics-2026.json';
export const metadata={title:'National Stats | Fourth Down'};
export default function Page(){return <NationalStats teams={data.teams} through={data.throughGameDate} fpiUpdated={data.fpiUpdatedAt}/>;}
