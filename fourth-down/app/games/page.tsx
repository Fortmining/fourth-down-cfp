import {privateOddsEnabled} from '../lib/private-odds-auth';
import TrackerViews from '../components/TrackerViews';
export const metadata={title:'Games | Fourth Down'};
export default function Page(){return <TrackerViews privateOdds={privateOddsEnabled()} view="games"/>;}
