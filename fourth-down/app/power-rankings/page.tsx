import AppFrame from '../components/AppFrame';
import PowerRankings from '../components/PowerRankings';
export const metadata={title:'Power Rankings | Fourth Down'};
export default function Page(){return <AppFrame title="Fourth Down Power Rankings." eyebrow="INDEPENDENT ANALYSIS" description="All 138 FBS teams. Offense, defense and the evidence behind every position."><nav className="scopeTabs" aria-label="Ranking source"><a href="/rankings?ranking=ap">AP</a><a href="/rankings?ranking=coaches">Coaches</a><a href="/rankings?ranking=cfp">CFP</a><a href="/power-rankings" aria-current="page">Power Rankings</a></nav><PowerRankings/></AppFrame>;}
