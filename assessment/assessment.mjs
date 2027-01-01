import {estimate} from './math.mjs';
const $=s=>document.querySelector(s);
const track=name=>window.Prime24Analytics?.send(name);
const fields=['Inquiries per month','Minutes per inquiry','Staff cost per hour ($)','Time saved after review (%)','Extra setup cost ($)','Monthly upkeep ($)'];
const inputs=fields.map((name,i)=>{
  const label=document.createElement('label');
  label.textContent=name;
  const input=document.createElement('input');
  Object.assign(input,{type:'number',required:true,min:0,max:[1e7,1440,1e7,100,1e7,1e7][i],step:i?'0.01':'1',value:[120,10,40,25,300,50][i]});
  label.append(input);
  $('.grid').append(label);
  return input;
});
const plans=[
 'Give each inquiry one owner and a reply deadline. Have a backup check unassigned requests at closing.',
 'List the three details needed to quote. Have staff review a draft requesting only missing information.',
 'Set a next-action date before closing a quote. Review overdue items daily and stop reminders on reply.',
 'Keep your current process. Revisit only if missed replies become a pattern.'
];
const money=v=>v.toLocaleString('en-US',{style:'currency',currency:'USD'});
const result=$('#result');
let report;
$('form').oninput=()=>{result.hidden=true};
$('form').onsubmit=e=>{
  e.preventDefault();
  const values=inputs.map(input=>input.valueAsNumber);
  const {hours,value,cost,net,roi}=estimate(...values);
  const gap=$('#gap').selectedIndex;
  $('article h2').textContent=gap===3||net<0.005?'Hold off on the pilot.':'Test the time savings first.';
  $('#plan').textContent=plans[gap]+' Log the next ten requests and compare minutes spent, missed replies and errors before committing.';
  $('#figures').textContent=hours.toFixed(2)+' hours per month could be freed, worth '+money(value)+' per month. First-year cost '+money(cost)+'. Net time value '+money(net)+' ('+roi.toFixed(1)+'% estimated ROI).';
  $('#basis').textContent='Break-even requires '+(values[2]?(cost/12/values[2]).toFixed(2)+' hours saved per month.':'a positive hourly value.')+' Cost includes the $1,500 pilot, extra setup and 12 months of upkeep.';
  result.hidden=false;
  report=['Prime24AI • '+$('#gap').value,...fields.map((f,i)=>f+' — '+values[i]),...Array.from(result.querySelectorAll('h2,p,small'),x=>x.textContent).slice(0,5),'https://prime24ai.com/assessment/'].join('\n\n');
  result.focus();result.scrollIntoView();track('assessment_complete');
};
$('#download').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([report],{type:'text/plain'}));
  a.download='Prime24AI-plan.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  track('assessment_download');
};
$('.cta').onclick=()=>track('assessment_review_click');
