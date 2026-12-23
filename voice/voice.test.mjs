import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {get} from 'node:http';
import WebSocket from 'ws';
import {createStudio, loadActor, readTicket, fromBrowser} from '../voice.mjs';
import {countMark} from '../src/relay.mjs';

async function setup(t,act){
  const app=createStudio({act});
  app.listen(0);
  await once(app.server,'listening');
  t.after(()=>app.stop());
  const origin='http://127.0.0.1:'+app.server.address().port;
  function socket(source=origin){
    return new WebSocket(origin.replace('http','ws')+'/line',{origin:source});
  }
  return {origin,socket,async call(ticket){
    const w=socket();
    await once(w,'open');
    const send=msg=>w.send(JSON.stringify(msg));
    async function turn(msg){
      const reply=once(w,'message',{signal:AbortSignal.timeout(2500)});
      send(msg);
      return JSON.parse((await reply)[0]);
    }
    return {w,send,turn,first:await turn({type:'begin',ticket}),
      answer:speech=>turn({type:'answer',speech}),key:digit=>turn({type:'key',digit})};
  }};
}
test('only sanitized, nonexpired tickets can resume',()=>{
  const good={word:'paper boat',route:'desk',expires:101};
  assert.deepEqual(readTicket({...good,secret:'omit'},100),good);
  for(const bad of [null,{...good,word:'<a>'},{...good,route:'unknown'},{...good,expires:100},
    {...good,expires:86400101}])assert.equal(readTicket(bad,100),null);
});
test('missing or mixed-up Gemini credentials cannot silently start',()=>{
  assert.throws(()=>loadActor({}));
  assert.throws(()=>loadActor({TWILIO_AUTH_TOKEN:'secret',GEMINI_API_KEY:'secret'}));
  assert.equal(typeof loadActor({GEMINI_API_KEY:'fictional-test'}),'function');
});
test('playback mark is separate from speech and bounded to five through two',()=>{
  for(const mark of ['five','four','three','two'])
    assert.equal(countMark(fromBrowser({type:'cut',mark}).utteranceUntilInterrupt),mark);
  for(const mark of ['one','zero','',null])assert.equal(fromBrowser({type:'cut',mark}),null);
  assert.equal(fromBrowser({type:'answer',speech:'four',mark:'five'}).mark,undefined);
  assert.equal(fromBrowser({type:'interrupt',utteranceUntilInterrupt:'five'}),null);
});
test('private assets and cross-origin access are blocked',async t=>{
  const {origin,socket}=await setup(t);
  for(const path of ['/', '/voice.css','/voice.js','/sounds/bell.wav']){
    const r=await fetch(origin+path);
    assert.equal(r.status,200);
    assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    await r.arrayBuffer();
  }
  for(const path of ['/.env','/voice.mjs','/src/actor.mjs','/voice','/events'])assert.equal((await fetch(origin+path)).status,404);
  const blocked=(headers)=>new Promise((ok,no)=>get(origin,{headers},r=>{r.resume();ok(r.statusCode)}).on('error',no));
  assert.equal(await blocked({host:'example.org'}),403);
  assert.equal(await blocked({'x-forwarded-for':'127.0.0.1'}),403);
  const w=socket('https://outside.example');
  const [err]=await once(w,'error');
  assert.match(err.message,/403/);
});
test('interrupt, wrong word, real rules, both choices, consent, return and erasure',async t=>{
  let modelTurns=0;
  const {call}=await setup(t,async(state,speech)=>{
    modelTurns++;
    return {line:'My sister kept the timetable.',word:'',intent:'advance'};
  });
  for(const [digit,route,clue] of [['1','train',/sunlight/],['2','desk',/tea/]]){
    const c=await call();
    assert.equal(c.first.stage,'word');
    let scene=await c.answer('marigold');
    assert.equal(scene.cue,'/sounds/bell.wav');
    assert.equal(scene.word,'marigold');
    scene=await c.answer('Your sister wrote it last night');
    assert.equal(scene.source,'model');
    assert.match(scene.line,/Five. Four. Three. Two. One.$/);
    c.send({type:'cut',mark:'five'});
    assert.equal((await c.answer('wrong')).misses,1);
    assert.equal((await c.answer('marigold')).stage,'count');
    c.send({type:'cut',mark:'four'});
    scene=await c.answer('three marigold');
    assert.match(scene.line,/stopped me at four/);
    assert.equal(scene.source,'rules');
    scene=await c.key(digit);
    assert.equal(scene.route,route);
    assert.equal(scene.ticketChange,undefined);
    const {ticketChange}=await c.key('9');
    assert.equal(ticketChange.word,'marigold');
    assert.equal(ticketChange.route,route);
    c.w.close();await once(c.w,'close');
    const morning=await call(ticketChange);
    assert.match(morning.first.line,clue);
    assert.equal((await morning.answer('Walk by the sea')).ticketChange,null);
    morning.w.close();await once(morning.w,'close');
  }
  assert.equal(modelTurns,4);
});
test('a model failure keeps the countdown playable and shows fallback',async t=>{
  const {call}=await setup(t,async()=>{throw Error('http_503')});
  const c=await call();
  await c.key('0');
  const m=await c.answer('You forgot me');
  assert.equal(m.source,'fallback');
  assert.equal(m.stage,'count');
  assert.equal((await c.key('0')).stage,'choice');
});
test('a disconnect aborts the unfinished actor',async t=>{
  const ready=Promise.withResolvers(),ended=Promise.withResolvers();
  const {call}=await setup(t,async(s,text,signal)=>{
    signal.addEventListener('abort',()=>ended.resolve('closed'),{once:true});
    ready.resolve();
    await ended.promise;throw Error('interrupted');
  });
  const c=await call();
  await c.answer('marigold');
  c.send({type:'answer',speech:'Your sister wrote it'});
  await ready.promise;c.w.close();
  assert.equal(await ended.promise,'closed');
});
test('the private rehearsal carries the crossed line, the four notes and a question on redial',async t=>{
  const {call}=await setup(t,async()=>{throw Error('http_503')});
  const c=await call();await c.answer('compass');await c.answer('Your brother left you this.');
  c.send({type:'cut',mark:'four'});
  const choice=await c.answer('compass');
  assert.match(choice.cue,/ink-\d+.wav/);
  const desk=await c.key('2');assert.equal(desk.bridged,false);
  const other=await c.key('3');assert.equal(other.stage,'echo');assert.equal(other.cue,'/sounds/crossing.wav');
  const reply=await c.answer('Have tea');assert.equal(reply.bridged,true);assert.equal(reply.stage,'ending');
  const {ticketChange}=await c.key('9');c.w.close();
  const morning=await call(ticketChange);
  assert.equal(morning.first.cue,choice.cue.replace('/ink-','/dawn-'));
  assert.equal((await morning.answer('Do you remember me?')).stage,'return');
  assert.equal((await morning.answer('Have some tea')).ticketChange,null);
  morning.w.close();
});
