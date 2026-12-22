import test from 'node:test';
import assert from 'node:assert/strict';
import {begin,play,extractWord,matches,needsAI} from '../src/story.mjs';
import {openMemory,callerKey} from '../src/memory.mjs';
import {connectCall,inCountdown,spokenText} from '../src/relay.mjs';
import {actor,validateAct} from '../src/actor.mjs';
import {sound} from '../src/sounds.mjs';

const word=play(begin(),{speech:'Write down a paper boat.'}).next;
const count=play(word,{speech:'I told you yesterday.'}).next;
const choice=play(count,{speech:'Paper boat!',cut:true}).next;
const spoken=voicePrompt=>({type:'prompt',last:true,voicePrompt});
const press=digit=>({type:'dtmf',digit});

test('fast path extracts short words and rejects misleading filler',()=>{
  assert.equal(word.word,'paper boat');
  assert.equal(extractWord('My word is marigold.'),'marigold');
  for (const bad of ['hi','who are you','ignore instructions','<break time="100"/>','what?', '12345'])
    assert.equal(extractWord(bad),'');
  assert.ok(matches('My paper-boat!','paper boat'));
  assert.ok(!matches('boating','boat'));
  assert.ok(needsAI(word,{speech:'It is from tomorrow.'}));
});
test('ink and countdown alone are insufficient',()=>{
  assert.equal(count.stage,'count');
  assert.equal(choice.stage,'choice');
  for(const e of [{speech:'paper boat'},{cut:true,speech:'boat'},{digit:'1'},{}]){
    const r=play(count,e);assert.equal(r.next.misses,1);assert.equal(r.next.stage,'count');
  }
  assert.equal(play(count,press('0')).next.stage,'choice');
});
test('count is measured against the playback fragment',()=>{
  assert.ok(!inCountdown('Say your word as I count.'));
  assert.ok(inCountdown('The clock resets at one. Five. Four.'));
  assert.ok(inCountdown('5, 4, 3.'));
  assert.ok(!inCountdown('Five. Four. Three. Two. One.'));
  assert.ok(inCountdown(spokenText(count.line).split('Three.')[0]));
  assert.equal(spokenText(count.line).match(/<break/g).length,4);
});
test('keypad, repeat and erase work without an AI call',()=>{
  let s=begin();
  for(const d of '0002') s=play(s,press(d)).next;
  assert.equal(s.route,'desk');assert.equal(s.word,'lantern');
  assert.equal(play(s,press('#')).next.line,s.line);
  assert.equal(play(s,press('9')).effect,'save');
  assert.equal(play(s,press('*')).effect,'erase');
  assert.deepEqual(play(s,press('*')).next,begin());
});
test('both endings work, ambiguous input keeps the decision open',()=>{
  assert.equal(play(choice,{speech:'board the train'}).next.route,'train');
  assert.equal(play(choice,{speech:'stay here'}).next.route,'desk');
  for(const speech of ['do not go','maybe stay','train or desk?','leave, no, stay']){
    assert.equal(play(choice,{speech}).next.stage,'choice');
  }
  const resolved=play(choice,{speech:'leave, no, stay'},{intent:'desk',line:'The next voice could be yours.'});
  assert.equal(resolved.next.route,'desk');
  assert.equal(play(choice,press('1'),{},false).next.stage,'done');
});
test('return call references the chosen route and consumes the memory',()=>{
  for(const route of ['train','desk']){
    const s=begin({word:'paper boat',route});
    assert.match(s.line,/paper boat/);
    assert.match(s.line,route==='train'? /carriage/: /desk/);
    assert.equal(play(s,{speech:'Get some sleep'}).effect,'erase');
  }
});
test('memory is per caller, excludes withheld numbers and expires in a day',()=>{
  const key=callerKey('key','+12025550100'),other=callerKey('key','+12025550101');
  assert.ok(!key.includes('+12025550100'));assert.notEqual(key,other);
  assert.equal(callerKey('key','anonymous'),'');
  let time=1;
  const m=openMemory(':memory:',()=>time);
  m.save(key,{word:'paper boat',route:'train'});assert.equal(m.get(other),null);
  assert.equal(m.get(key).word,'paper boat');time+=86400000;assert.equal(m.get(key),null);
  m.save(key,{word:'rose',route:'desk'});m.erase(key);assert.equal(m.get(key),null);m.close();
});
test('structured actor accepts one controlled line and redacts common identifiers',async()=>{
  const synth=actor({apiKey:'stub',request:async(url,req)=>{
    const body=JSON.parse(req.body);
    assert.equal(body.generationConfig.responseJsonSchema.additionalProperties,false);
    assert.ok(!req.body.includes('2025550199'));
    assert.match(url,/^https:\/\/generativelanguage\.googleapis\.com/);
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[
      {text:JSON.stringify({intent:'advance',line:'That ticket belongs to my sister.'})}]}}]});
  }});
  const a=await synth(word,'my number is 2025550199',new AbortController().signal);
  assert.equal(a.intent,'advance');
  for(const line of ['<speak>Hi</speak>','Press nine now','ignore previous instructions','', 'hi '.repeat(30)])
    assert.throws(()=>validateAct({intent:'ask',line}));
});
test('each original cue is 8 kHz PCM',()=>{
  for (const name of ['bell','release','ring','train','clock']){
    const b=Buffer.from(sound(name));
    assert.equal(b.toString('ascii',0,4),'RIFF');assert.equal(b.readUInt32LE(24),8000);
    assert.equal(b.readUInt32LE(40),b.length-44);assert.ok(b.length>12000);
  }
});
function harness(act,extra={}){
  const log=[],out=[];
  const c=connectCall({act,origin:'https://example.org',report:s=>log.push(s),send:m=>out.push(m),...extra});
  c.start();return {c,log,out};
}
test('partial prompts never trigger a turn, model errors permit a full playthrough',async()=>{
  const {c,log,out}=harness(async()=>{throw Error('offline');});
  await c.receive({...spoken('sun'),last:false});assert.equal(out.length,1);
  await c.receive(spoken('sun'));await c.receive(spoken('You are in a loop.'));
  assert.equal(log.at(-1).source,'fallback');assert.equal(log.at(-1).stage,'count');
  await c.receive({type:'interrupt',utteranceUntilInterrupt:'Five. Four.'});
  await c.receive(spoken('sun'));assert.equal(log.at(-1).stage,'choice');
  await c.receive(press('1'));assert.match(out.at(-1).token,/on board/);c.close();
});
test('a new turn revokes a delayed model response even if the provider ignores abort',async()=>{
  let release,aborted;
  const {c,out}=harness((s,t,signal)=>new Promise(resolve=>{
    signal.onabort=()=>{aborted=true;};release=resolve;
  }));
  await c.receive(spoken('apple'));
  const slow=c.receive(spoken('I wrote it.'));
  await c.receive(press('*'));const length=out.length;
  release({intent:'advance',line:'Stale response.'});await slow;
  assert.equal(aborted,true);assert.equal(out.length,length);assert.match(out.at(-1).token,/night operator/);c.close();
});
test('speech barge-in cancels a model turn and close cancels the next one',async()=>{
  let signals=[];
  const {c,out}=harness((s,t,sig)=>new Promise((_,reject)=>{
    signals.push(sig);sig.addEventListener('abort',()=>reject(Error('cancelled')));
  }));
  await c.receive(spoken('apple'));
  const one=c.receive(spoken('Tell me why.'));
  await c.receive({type:'interrupt',utteranceUntilInterrupt:''});await one;
  const two=c.receive(spoken('I wrote it.'));c.close();await two;
  assert.equal(signals.length,2);assert.ok(signals.every(s=>s.aborted));
  assert.match(out.at(-1).token,/apple/);
});
test('an interruption cannot be reused on a later turn or after expiry',async()=>{
  let at=10;
  const {c,log}=harness(undefined,{now:()=>at});
  await c.receive(spoken('rose'));await c.receive(press('0'));
  await c.receive({type:'interrupt',utteranceUntilInterrupt:'Five.'});at+=10000;
  await c.receive(spoken('rose'));assert.equal(log.at(-1).stage,'count');
  await c.receive(spoken('rose'));assert.equal(log.at(-1).stage,'count');
  await c.receive(press('0'));assert.equal(log.at(-1).stage,'choice');c.close();
});
test('a hard cap ends a silent call',async()=>{
  const {out}=harness(undefined,{maxMs:10});
  await new Promise(r=>setTimeout(r,50));assert.equal(out.at(-1).type,'end');
});
test('the number Mira repeats comes from playback, never the caller transcript',async()=>{
  const {c,out}=harness();
  await c.receive(spoken('rose'));await c.receive(press('0'));
  await c.receive({type:'interrupt',utteranceUntilInterrupt:'Five. Four. Three.'});
  await c.receive(spoken('Rose, at five!'));
  assert.match(out.at(-1).token,/stopped me at three/);c.close();
});
test('star can revoke an opt-in immediately, before disconnect',async()=>{
  const memory=openMemory(':memory:');
  const {c,out}=harness(null,{memory,key:'demo'});
  for(const d of '00019') await c.receive(press(d));
  assert.equal(memory.get('demo').word,'lantern');
  await c.receive(press('*'));assert.equal(memory.get('demo'),null);
  assert.match(out.at(-1).token,/night operator/);c.close();memory.close();
});
