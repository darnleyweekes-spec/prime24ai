import test from 'node:test';
import assert from 'node:assert/strict';
import {draft,report,review,backlog} from './review.mjs';

const metrics={...Object.fromEntries(Object.keys(draft.metrics).map(k=>[k,0])),
  period:'Sample',source:'Synthetic',deliveryHours:4,hourlyCost:25,developmentHours:2,
  infrastructure:20,price:300,benefit:500,availableHours:6,targetMargin:0.5,revenue:200};
function candidate(){
  const r=structuredClone(draft);
  for(const group of [r.decision,r.acceptance,r.release,r.approval])
    for(const k in group) group[k]='test';
  return {...r,version:'test',kind:'paid',metrics,verified:true,verdict:'build'};
}
test('development, margin and revenue use distinct denominators',()=>{
  const r=report(metrics);
  assert.equal(r.development,50);
  assert.equal(r.margin,.6);
  assert.equal(r.revenuePerDeliveryHour,50);
  assert.equal(r.retention,null);
  assert.equal(report({...metrics,deliveryHours:0}).revenuePerDeliveryHour,null);
  assert.equal(report({...metrics,startingCustomers:4,retainedCustomers:3,payingCustomers:5}).retention,.75);
  assert.match(review(candidate()),/manually/);
});
for(const [field,value] of Object.entries({startingCustomers:-1,referrals:.2,retainedCustomers:1,
  revenue:NaN,price:0,benefit:300,supportHours:1,targetMargin:.7,customerHours:null,developmentHours:10})){
  test('blocks invalid or unsustainable '+field,()=>{
    assert.throws(()=>review({...candidate(),metrics:{...metrics,[field]:value}}));
  });
}
test('every evidence field required',()=>{
  for(const group of ['approval','acceptance','decision','release']){
    for(const k in draft[group]){
      const r=candidate();
      r[group][k]=' ';
      assert.throws(()=>review(r),/Missing/);
    }
  }
});
test('rejects stale approval, hold or unverified build',()=>{
  for(const change of [{version:'new'},{verdict:'hold'},{verified:false}])
    assert.throws(()=>review({...candidate(),...change}));
});
test('free tools still require capacity',()=>{
  const r={...candidate(),kind:'free',plannedHours:3,availableHours:2};
  assert.throws(()=>review(r),/capacity/);
  review({...r,availableHours:3});
});
test('groups repeated requests and rejects unsourced feedback',()=>{
  const a={source:'test',date:'2026-12-24',request:'Intake',outcome:'open'};
  const r={feedback:[a,{...a,request:' intake '}],research:[]};
  assert.equal(backlog(r)[0][1].length,2);
  assert.throws(()=>backlog({...r,feedback:[{}]}));
});
