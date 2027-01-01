import {estimate} from '../assessment/math.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
test('includes setup, recurring costs and human review',()=>{
  assert.deepEqual(estimate(120,10,40,25,300,50),{hours:5,value:200,cost:2400,net:0,roi:0});
});
test('no volume means a loss',()=>assert.equal(estimate(0,5,20,100,0,0).roi,-100));
test('invalid estimates fail',()=>{
  for(const v of [NaN,101,-1,Infinity]) assert.throws(()=>estimate(1,10,50,v,0,0));
  assert.throws(()=>estimate(.5,1,2,5,0,0));
});
