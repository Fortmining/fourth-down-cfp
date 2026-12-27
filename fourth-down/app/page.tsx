import {privateOddsEnabled} from './lib/private-odds-auth';
import FanDashboard from './components/FanDashboard';
export default function Page(){return <FanDashboard privateOdds={privateOddsEnabled()}/>;}
