import {test} from 'node:test';
import assert from 'node:assert/strict';
import twilio from 'twilio';
import {handler} from '../twilio/platform.cjs';

const settings={STATION_ORIGIN:'https://station.example/',DOMAIN_NAME:'night.example'};
async function run(t,fetchImpl,attempt,config=settings){
  const original=globalThis.fetch;
  const old=globalThis.Twilio;
  globalThis.Twilio=twilio;
  globalThis.fetch=fetchImpl;
  t.after(()=>{globalThis.fetch=original;globalThis.Twilio=old;});
  const event={attempt,From:'+12025550123',STATION_ORIGIN:'https://caller.invalid'};
  let responses=0,xml;
  await handler(config,event,(err,res)=>{assert.ifError(err);responses++;xml=String(res);});
  assert.equal(responses,1);
  assert.doesNotMatch(xml,/12025550123|caller.invalid/);
  return xml;
}
test('optional front desk checks only a fixed health URL and redirects warm calls by POST',async t=>{
  const xml=await run(t,async(url,options)=>{
    assert.equal(url,'https://station.example/health');
    assert.equal(options.redirect,'error');assert.ok(options.signal);
    assert.equal(options.body,undefined);
    return Response.json({mode:'configured'});
  });
  assert.match(xml,/<Redirect method="POST">https:\/\/station.example\/voice<\/Redirect>/);
  assert.doesNotMatch(xml,/Say|Pause/);
});
test('a cold start uses spoken instructions and a bounded redirect back to the Function',async t=>{
  const xml=await run(t,async()=>{throw Error('timeout');},'0');
  assert.match(xml,/switchboard/);assert.match(xml,/<Pause length="6"/);
  assert.match(xml,/night.example\/platform\?attempt=1/);
  assert.doesNotMatch(xml,/\/voice/);
});
test('the front desk ends a prolonged outage instead of looping',async t=>{
  const xml=await run(t,async()=>new Response('offline',{status:503}),'5');
  assert.match(xml,/Hangup/);assert.doesNotMatch(xml,/Redirect/);
});
test('rehearsal mode cannot receive live callers',async t=>{
  const xml=await run(t,async()=>Response.json({mode:'rehearsal'}));
  assert.match(xml,/Hangup/);assert.doesNotMatch(xml,/Redirect/);
});
test('invalid configuration ends without making any external request',async t=>{
  let calls=0;
  const xml=await run(t,async()=>{calls++;},undefined,{...settings,STATION_ORIGIN:'https://station.example/elsewhere'});
  assert.equal(calls,0);assert.match(xml,/Hangup/);
});
