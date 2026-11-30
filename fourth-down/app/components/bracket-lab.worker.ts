import {createSimulation,type SimulationInput} from '../lib/bracket-lab-simulation';

self.onmessage = ({data}:MessageEvent<SimulationInput>)=>{
 try {
  const simulation=createSimulation(data);
  let completed=0;
  while(completed<data.runs){
   completed=simulation.step(1000);
   self.postMessage({completed});
  }
  self.postMessage({result:simulation.result()});
 } catch(error) {
  self.postMessage({error:error instanceof Error?error.message:'Simulation failed.'});
 }
};
