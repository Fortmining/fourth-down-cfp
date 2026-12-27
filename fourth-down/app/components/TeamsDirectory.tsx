'use client';
import AppFrame from './AppFrame';
import ProgramGrid from './ProgramGrid';
export default function TeamsDirectory(){
 return <AppFrame title="All FBS Teams" eyebrow="FOURTH DOWN" description="Schedules, rosters, recruiting and transfers by program."><ProgramGrid/></AppFrame>;
}
