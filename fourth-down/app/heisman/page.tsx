import AppFrame from '../components/AppFrame';
import HeismanRace from '../components/HeismanRace';
export const metadata={title:'Heisman Race | Fourth Down',description:'Independent weekly contenders, player production and the latest Heisman announcements.'};
export default function Page(){return <AppFrame title="The Heisman Race." eyebrow="COLLEGE FOOTBALL’S BIGGEST INDIVIDUAL HONOR" description="Ten contenders. Their production, their next stage and the shape of the race."><HeismanRace/></AppFrame>;}
