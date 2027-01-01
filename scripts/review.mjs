import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const blank = names => Object.fromEntries(names.split(' ').map(key => [key, '']));
const decision = blank('need founderUse evidence alternative lossIfRemoved profitability brand rationale');
const acceptance = blank('prototype internalUse friction edgeTests refinement comparison verification onboarding');
const release = blank('problem user demo implementation architecture stack failures improvements limits results versionHistory releaseDate');
const metrics = blank('period source qualifiedVisitors completedDemos returningUsers payingCustomers startingCustomers retainedCustomers outcomes referrals deliveryHours maintenanceHours supportHours debtHours availableHours revenue infrastructure hourlyCost developmentHours customerHours customerHourlyCost otherCustomerCosts price benefit targetMargin');
export const draft = {decision, acceptance, release, metrics, verdict:'hold', verified:false,
  feedback:[], research:[], approval:{reviewer:'',version:'',reference:''}, version:''};

function requireFields(data, shape){
  for(const key of Object.keys(shape)){
    if(typeof data?.[key] !== 'string' || !data[key].trim()) throw Error('Missing '+key);
  }
}
export function report(m){
  requireFields(m,{period:'',source:''});
  for(const key of Object.keys(metrics).slice(2)){
    if(!Number.isFinite(m[key]) || m[key]<0 ||
       (Object.keys(metrics).slice(2,10).includes(key) && !Number.isSafeInteger(m[key])))
      throw Error('Invalid '+key);
  }
  if(m.retainedCustomers>m.startingCustomers || m.retainedCustomers>m.payingCustomers || m.targetMargin>1)
    throw Error('Invalid cohort or margin');
  const hours=m.deliveryHours+m.maintenanceHours+m.supportHours+m.debtHours;
  const development=m.developmentHours*m.hourlyCost;
  const direct=hours*m.hourlyCost+m.infrastructure;
  const customerCost=m.price+m.customerHours*m.customerHourlyCost+m.otherCustomerCosts;
  const margin=m.price ? (m.price-direct)/m.price : null;
  const holds=[];
  if(hours+m.developmentHours>m.availableHours) holds.push('Capacity exceeded');
  if(customerCost>=m.benefit) holds.push('No positive customer return');
  if(margin===null || margin<m.targetMargin || m.price<=direct+development) holds.push('Unsustainable price');
  return {...m,development,direct,customerCost,customerNet:m.benefit-customerCost,margin,
    remainingHours:m.availableHours-hours-m.developmentHours,
    retention:m.startingCustomers ? m.retainedCustomers/m.startingCustomers : null,
    revenuePerDeliveryHour:m.deliveryHours ? m.revenue/m.deliveryHours : null,holds};
}
export function review(record){
  requireFields(record.decision, decision);
  requireFields(record.acceptance, acceptance);
  requireFields(record.release, release);
  requireFields(record,{version:''});
  if(record.verdict!=='build'||record.verified!==true) throw Error('Hold for verification or decision');
  if(record.kind==='paid'){
    const {holds}=report(record.metrics);
    if(holds.length) throw Error(holds.join(', '));
  }else if(record.kind==='free'){
    const {plannedHours, availableHours}=record;
    if(!Number.isFinite(plannedHours)||plannedHours<=0||!Number.isFinite(availableHours)||plannedHours>availableHours) throw Error('Check free project capacity');
  }else throw Error('Specify paid or free');
  requireFields(record.approval,draft.approval);
  if(record.approval.version!==record.version) throw Error('Approval version mismatch');
  return 'Review recorded. Confirm evidence and approval manually before publishing.';
}
export function backlog(record){
  const groups=new Map();
  for(const type of ['feedback','research']){
    for(const item of record[type]){
      requireFields(item, type==='feedback' ? blank('date source request outcome') :
        blank('date source request works friction overlooked improvement'));
      const key=item.request.trim().toLowerCase();
      if(!groups.has(key)) groups.set(key,[]);
      groups.get(key).push({...item,type});
    }
  }
  return [...groups].sort((a,b)=>b[1].length-a[1].length);
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [, ,action,file]=process.argv;
  if(!file || resolve(file).startsWith(process.cwd()+'/')) throw Error('Use a private file outside the repository');
  if(action==='draft') writeFileSync(file,JSON.stringify({...draft,kind:'',plannedHours:'',availableHours:''},null,2),{flag:'wx',mode:0o600});
  else{
    const record=JSON.parse(readFileSync(file,'utf8'));
    const run=new Map([['report',()=>report(record.metrics)],['check',()=>review(record)],['backlog',()=>backlog(record)]]);
    if(!run.has(action)) throw Error('Use draft, report, backlog or check');
    console.log(JSON.stringify(run.get(action)(),null,2));
  }
}
