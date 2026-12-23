import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import twilio from 'twilio';
import WebSocket from 'ws';
import {createApp,settings} from '../src/server.mjs';

const origin='https://station.example',account='AC'+'a'.repeat(32),token='unit-test-token',monitor='local-fixture-key-'.repeat(2);
const cfg=settings({TWILIO_ACCOUNT_SID:account,TWILIO_AUTH_TOKEN:token,PUBLIC_ORIGIN:origin,
  GEMINI_API_KEY:'local-test-only',MEMORY_SECRET:'x'.repeat(40),MEMORY_DB:':memory:',MONITOR_KEY:monitor});
const sign=(url,fields={})=>twilio.getExpectedTwilioSignature(token,url,fields);
const fakeActor=async(s,speech)=>({line:'That sounds just like my sister.',intent:'advance',word:''});
async function serve(t,config=cfg){
  const app=createApp(config,{act:fakeActor});
  app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
  t.after(()=>app.stop());
  return 'http://127.0.0.1:'+app.server.address().port;
}
async function webhook(base,from='+12025550173'){
  const fields={AccountSid:account,CallSid:'CA'+randomBytes(16).toString('hex'),From:from,To:'+12025550178'};
  const response=await fetch(base+'/voice',{method:'POST',body:new URLSearchParams(fields),
      headers:{'x-twilio-signature':sign(origin+'/voice',fields)}});
  assert.equal(response.status,200);
  const xml=await response.text();
  assert.match(xml,/<ConversationRelay url="wss:\/\/station.example\/relay"/);
  assert.match(xml,/partialPrompts="true"/);assert.match(xml,/partialPromptOnHangup="false"/);
  assert.match(xml,/reportInputDuringAgentSpeech="any"/);assert.match(xml,/dtmfDetection="true"/);
  const ticket=xml.match(/name="ticket" value="([^"]+)"/)[1];
  return {type:'setup',callSid:fields.CallSid,accountSid:account,customParameters:{ticket}};
}
async function socket(base){
  const w=new WebSocket(base.replace(/^http/,'ws')+'/relay',{headers:{'X-Twilio-Signature':sign(origin+'/relay')}});
  await once(w,'open');return w;
}
async function turn(w,...frames) {
  const received=[];
  return await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{w.off('message',read);reject(Error('missing reply'));},4000);
    function read(data){
      const msg=JSON.parse(data);received.push(msg);
      if(msg.type==='text'){
        clearTimeout(timer);w.off('message',read);resolve({token:msg.token,received});
      }
    }
    w.on('message',read);
    for(const m of frames) w.send(JSON.stringify(m));
  });
}
const say=voicePrompt=>({type:'prompt',voicePrompt,last:true});
const key=digit=>({type:'dtmf',digit});
const interrupt=utteranceUntilInterrupt=>({type:'interrupt',utteranceUntilInterrupt});
test('local signed webhook → WebSocket → interruption → ending → return call',async t=>{
  const base=await serve(t),setup=await webhook(base),w=await socket(base);
  assert.match((await turn(w,setup)).token,/Mira/);
  const ink=await turn(w,say('marigold'));
  assert.deepEqual(ink.received.map(m=>m.type),['hints','play','text']);
  assert.match(ink.token,/marigold/);assert.match(ink.received[1].source,/bell.wav/);
  const prompt=await turn(w,say('I met your sister by the sea'));
  assert.match(prompt.token,/my sister/);assert.match(prompt.token,/Five/);
  assert.match((await turn(w,interrupt('Five. Four.'),say('Marigold!'))).token,/stopped me at four.*No bell/);
  assert.match((await turn(w,key('2'))).token,/I stayed/);
  assert.match((await turn(w,key('9'))).token,/one day/);w.close();
  const w2=await socket(base);
  const welcome=await turn(w2,await webhook(base));
  assert.match(welcome.token,/morning/);assert.match(welcome.token,/marigold/);
  await turn(w2,say('Walk by the sea'));w2.close();
  const w3=await socket(base);
  assert.doesNotMatch((await turn(w3,await webhook(base))).token,/marigold/);w3.close();
  const events=await (await fetch(base+'/events',{headers:{Authorization:'Bearer '+monitor}})).text();
  assert.match(events,/"inWindow":true/);assert.match(events,/"source":"model"/);
  assert.doesNotMatch(events,/marigold|1202555|sister|by the sea/i);
  const replay=await socket(base);replay.send(JSON.stringify(setup));assert.equal((await once(replay,'close'))[0],1008);
});
test('unauthorized forms, websocket upgrades, and dashboard requests are rejected',async t=>{
  const base=await serve(t);
  const res=await fetch(base+'/voice',{method:'POST',body:new URLSearchParams({From:'anonymous'})});
  assert.equal(res.status,403);assert.equal((await fetch(base+'/events')).status,401);
  const w=new WebSocket(base.replace(/^http/,'ws')+'/relay');
  await assert.rejects(once(w,'open'),/403/);
  const setup=await webhook(base);
  const invalid=await socket(base);
  invalid.send(JSON.stringify({...setup,callSid:'CAfake'}));assert.equal((await once(invalid,'close'))[0],1008);
});
test('rehearsal works with no credentials and cannot trigger a phone session',async t=>{
  const base=await serve(t,settings({}));
  assert.match(await (await fetch(base+'/')).text(),/The Night Operator/);
  assert.equal((await fetch(base+'/voice',{method:'POST'})).status,503);
  assert.equal((await fetch(base+'/.env')).status,404);
  assert.equal((await fetch(base+'/sounds/bell.wav')).headers.get('content-type'),'audio/wav');
  assert.throws(()=>settings({NODE_ENV:'production'}));
  assert.throws(()=>settings({PUBLIC_ORIGIN:'https://foo.bar/other'}));
});

test('a board follows one signed call through the crossing without disclosing speech or identity',async t=>{
  const base=await serve(t);
  const create=async source=>fetch(base+'/board',{method:'POST',headers:{origin:source,'x-night-board':'1'}});
  assert.equal((await create('https://elsewhere.example')).status,403);
  const a=await (await create(origin)).json(),b=await (await create(origin)).json();
  const view=(token,method='GET')=>fetch(base+'/board',{method,headers:{origin,'x-night-board':'1',authorization:'Bearer '+token}});
  assert.equal((await view(a.code)).status,401);
  const w=await socket(base),setup=await webhook(base);
  await turn(w,setup);
  assert.match((await turn(w,key('7'))).token,/six digits/);
  assert.match((await turn(w,...[...a.code].map(key))).token,/Board connected/);
  const other=await socket(base);await turn(other,await webhook(base,'+12025550172'));
  await turn(other,key('7'));assert.match((await turn(other,...[...a.code].map(key))).token,/unavailable/);
  await turn(other,say('lantern'));other.close();
  await turn(w,say('marigold'));await turn(w,say('Your sister left you flowers.'));
  const won=await turn(w,interrupt('Five. Four. Three.'),say('marigold'));
  const url=won.received.find(m=>m.type==='play').source;
  assert.match(url,/sounds\/ink-\d+\.wav/);
  assert.equal((await fetch(base+new URL(url).pathname)).status,200);
  assert.match((await turn(w,key('2'))).token,/Extension three/);
  assert.match((await turn(w,key('3'))).token,/Do I ever get out/);
  await turn(w,say('We made it to morning'));await turn(w,key('9'));
  const data=await (await view(a.token)).json();
  assert.equal(data.paired,true);assert.equal(data.events.at(-1).event,'save');
  assert.ok(data.events.some(e=>e.stage==='echo' && e.stoppedAt==='three'));
  assert.ok(data.events.some(e=>e.inWindow && e.mark==='three'));
  assert.ok(data.events.some(e=>e.source==='model' && typeof e.serverMs==='number'));
  const raw=JSON.stringify(data);
  assert.doesNotMatch(raw,/marigold|lantern|sister|flowers|1202555|made it|voicePrompt|accountSid/i);
  assert.ok(!raw.includes(setup.callSid));assert.ok(!raw.includes(a.token));
  assert.deepEqual(await (await view(b.token)).json(),{paired:false,events:[]});
  assert.equal((await view(a.token,'DELETE')).status,204);
  assert.equal((await view(a.token)).status,401);w.close();
  const next=await socket(base);
  const dawn=await turn(next,await webhook(base));
  assert.equal(dawn.received.find(m=>m.type==='play').source,url.replace('/ink-','/dawn-'));
  assert.match((await turn(next,say('Do you remember me?'))).token,/marigold/);
  await turn(next,say('Go see the sea'));next.close();
});
