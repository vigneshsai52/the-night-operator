import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {actor,reason,MODELS,DEADLINE,loadActor} from '../src/actor.mjs';
import {begin,play} from '../src/story.mjs';
import {connectCall} from '../src/relay.mjs';

const story=play(begin(),{speech:'lantern'}).next;
const desk=begin({route:'desk',word:'lantern'});
const choice=play(play(story,{speech:'A light in the dark'}).next,{digit:'0'}).next;
const plan='Make another cup of tea for the version of yourself who called last night. Tell her we finally escaped midnight.';
const key='local-fake-value';
const speech=voicePrompt=>({type:'prompt',voicePrompt,last:true});
function answer(obj={intent:'advance',line:'A light after midnight.'}){
  return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(obj)}]}}]});
}
const route=url=>url.split('models/')[1].split(':')[0];
function build(request,opts={}){return actor({apiKey:key,request,...opts})}

test('one short, redacted, stage-specific request and a validated reply',async()=>{
  let n=0;
  const act=build(async(url,options)=>{
    n++;
    assert.equal(route(url),MODELS[0]);
    assert.equal(options.redirect,'error');
    assert.equal(options.headers['x-goog-api-key'],key);
    assert.doesNotMatch(options.body,/local-fake-value|2025559999|private@example/);
    const schema=JSON.parse(options.body).generationConfig.responseJsonSchema;
    assert.deepEqual(schema.required,['line']);
    return answer({line:'My first morning. Two cups.'});
  });
  const r=await act(desk,'private@example.org 2025559999');
  assert.equal(n,1);assert.equal(r.intent,'advance');assert.equal(r.model,MODELS[0]);
});
test('a stalled request is aborted, followed by an alternate, then recovery',async()=>{
  let at=500,signal;const names=[];
  const act=build(async(url,opt)=>{
    names.push(route(url));
    if(names.length===1){signal=opt.signal;return new Promise(()=>{})}
    return answer();
  },{clock:()=>at,timeout:140});
  await assert.rejects(act(story,'story'),/timeout/);
  assert.ok(signal.aborted);assert.equal(names.length,1);
  await act(story,'story');at+=45001;await act(story,'story');
  assert.deepEqual(names,[MODELS[0],MODELS[1],MODELS[0]]);
});
test('a delayed response body cannot complete a timed-out turn',async()=>{
  const latch=Promise.withResolvers();let signal;
  const act=build(async(url,opt)=>{signal=opt.signal;return {ok:true,json:()=>latch.promise}},{timeout:50});
  await assert.rejects(act(story,'a detail'),/timeout/);
  assert.ok(signal.aborted);
  latch.resolve(await answer().json());
});
test('a cancelled call does not penalize a healthy provider',async()=>{
  const names=[];
  const act=build(async url=>{names.push(route(url));return names.length===1?new Promise(()=>{}):answer()});
  const controller=new AbortController();
  const first=act(story,'old',controller.signal);controller.abort();
  await assert.rejects(first,{name:'AbortError'});await act(story,'new');
  assert.deepEqual(names,[MODELS[0],MODELS[0]]);
});
test('a 503 changes the next turn only and never waits through a retry',async()=>{
  const seen=[];
  const act=build(async url=>{seen.push(route(url));return new Response('private data',{status:503})});
  await assert.rejects(act(story,'one'),/http_503/);
  assert.deepEqual(seen,[MODELS[0]]);
  await assert.rejects(act(story,'two'),/http_503/);
  await assert.rejects(act(story,'three'),/cooldown/);
  assert.deepEqual(seen,MODELS);
});
test('quota, billing and key errors pause all models and honor Retry-After',async()=>{
  for(const code of [400,401,403,429]){
    let at=1,n=0;
    const act=build(async()=>{n++;return new Response('private',{status:code,headers:{'Retry-After':'90'}})},{clock:()=>at});
    await assert.rejects(act(story,'one'),new RegExp('http_'+code));
    at+=65000;await assert.rejects(act(story,'two'),/cooldown/);assert.equal(n,1);
    at+=26000;await assert.rejects(act(story,'three'),new RegExp('http_'+code));assert.equal(n,2);
  }
});
test('errors expose only approved diagnostic labels',async()=>{
  assert.equal(reason(new Error('a private phone number')),'unavailable');
  assert.equal(reason(new SyntaxError('caller text')),'invalid_json');
  await assert.rejects(build(async()=>{throw TypeError('remote address')})(story,'hi'),/^Error: network$/);
  await assert.rejects(build(async()=>answer({line:'<markup>'}))(desk,'hello'),/bad_line/);
  await assert.rejects(build(async()=>answer({line:'No.',intent:'train'}))(story,'go'),/bad_intent/);
  await assert.rejects(build(async()=>Response.json({candidates:[]}))(desk,'hello'),/incomplete/);
  assert.throws(()=>loadActor({GEMINI_API_KEY:key,GEMINI_MODEL:'unknown'}));
});
test('local reactions acknowledge the tea and the sea without quoting arbitrary input',()=>{
  const reply=play(desk,{speech:plan});
  assert.match(reply.next.line,/two cups/);assert.equal(reply.effect,'erase');
  assert.match(play(desk,{speech:'go plant marigold by the sea'}).next.line,/tide/);
  assert.doesNotMatch(play(desk,{speech:'repeat these 123456789 digits'}).next.line,/123456789/);
  assert.match(play(story,{speech:'lantern light'}).next.line,/glow/);
});
test('Mira announces the route only once and keeps the reveal',()=>{
  const deskLine=play(choice,{speech:'stay'},{intent:'desk',line:'I will stay.'}).next.line;
  assert.doesNotMatch(deskLine,/I stayed/);assert.match(deskLine,/other phone/);
  assert.doesNotMatch(play(choice,{speech:'leave'},{intent:'train',line:'I will board.'}).next.line,/on board/);
  assert.match(play(choice,{digit:'1'}).next.line,/on board/);
  assert.match(play(choice,{digit:'2'}).next.line,/I stayed/);
});
test('a late actor can never replace the local ending or erase the ticket twice',async()=>{
  const out=[],events=[],delayed=Promise.withResolvers();let erasures=0;
  const call=connectCall({
    send:m=>out.push(m),report:e=>events.push(e),key:'local',origin:'https://station.example',cueDelayMs:8,
    act:build(()=>delayed.promise,{timeout:90}),
    memory:{get:()=>desk,erase:()=>erasures++}
  });
  call.start();
  await call.receive(speech(plan));
  const cues=out.filter(m=>m.type==='play');
  assert.equal(cues.length,2);
  assert.match(cues[0].source,/\/sounds\/dawn-\d+\.wav$/);
  const tick=cues[1];
  assert.equal(tick.source,'https://station.example/sounds/clock.wav');
  assert.equal(tick.preemptible,true);assert.ok(tick.interruptible);
  assert.match(out.at(-1).token,/two cups/);assert.equal(erasures,1);
  assert.equal(events.at(-1).reason,'timeout');assert.equal(events.at(-1).source,'fallback');
  assert.doesNotMatch(JSON.stringify(events),/lantern|another cup|late response/);
  const count=out.length;
  delayed.resolve(answer({line:'late response'}));await wait(10);
  assert.equal(out.length,count);assert.equal(erasures,1);call.close();
});
test('the clock cannot start after a hang-up',async()=>{
  const out=[];
  const c=connectCall({send:m=>out.push(m),cueDelayMs:20,origin:'',act:build(()=>new Promise(()=>{}))});
  c.start();await c.receive(speech('lantern'));const n=out.length;
  const pending=c.receive(speech('please listen'));c.close();await pending;await wait(35);
  assert.equal(out.length,n);
});
test('the same 2600 ms deadline bounds check and both transports',()=>{
  assert.equal(DEADLINE,2600);
  assert.equal(MODELS.length,2);
});
