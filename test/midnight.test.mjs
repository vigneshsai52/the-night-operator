import {test} from 'node:test';
import assert from 'node:assert/strict';
import {begin,play,needsAI} from '../src/story.mjs';
import {actor} from '../src/actor.mjs';
import {connectCall,countMark} from '../src/relay.mjs';
import {cues,sound,motif,tuneName,tuneNotes} from '../src/sounds.mjs';
import {createBoards} from '../src/board.mjs';

const say=speech=>({speech});
const key=digit=>({digit});
const prompt=voicePrompt=>({type:'prompt',last:true,voicePrompt});
const press=digit=>({type:'dtmf',digit});
const word=play(begin(),say('marigold')).next;
const count=play(word,say('Your brother left you a compass.')).next;
const choice=play(count,{speech:'marigold',cut:true,mark:'three'}).next;
const desk=play(choice,key('2')).next;
const morning=begin(desk);

test('a true interruption chooses the seat or extension, keypad never invents a number',()=>{
  for(const mark of ['two','three','four','five']){
    const stopped=play(count,{speech:'five marigold',cut:true,mark}).next;
    assert.match(play(stopped,key('1')).next.line,new RegExp('Seat '+mark));
    assert.match(play(stopped,key('2')).next.line,new RegExp('Extension '+mark));
  }
  const viaZero=play(count,key('0')).next;
  assert.doesNotMatch(play(viaZero,key('1')).next.line,/Seat/);
  assert.doesNotMatch(play(viaZero,key('2')).next.line,/Extension/);
  assert.equal(play(count,{speech:'marigold',mark:'four',cut:false}).next.stage,'count');
});
test('a correction, a hesitation and a question have different consequences without Gemini',()=>{
  const r=play(choice,say("Stay at the desk. Actually, wait, no! Take the train. You've spent enough nights here."));
  assert.equal(r.next.route,'train');assert.match(r.next.line,/needle/);
  assert.equal(play(choice,say("Take the train, on second thought stay here.")).next.route,'desk');
  for(const text of ['Do I stay or go?','maybe stay','I don’t know','what do you want','are you afraid?','Can I board too?']){
    assert.equal(play(choice,say(text)).next.stage,'choice');
  }
  assert.match(play(choice,say('what do you want?')).next.line,/sea/);
  assert.match(play(word,say('Your brother gave you a compass.')).next.line,/north/);
});
test('questions leave the morning ticket alive and local questions cost no model turn',()=>{
  for(const text of ['What time is it?', 'Do you remember me?', 'Who are you?', 'Where are you?', 'Help']){
    assert.equal(needsAI(morning,say(text)),false);
    const r=play(morning,say(text));assert.equal(r.next.stage,'return');assert.ok(!r.effect);
  }
  assert.equal(play(morning,say('What about the lighthouse?'),{line:'It is still lit.'}).next.stage,'return');
  const r=play(morning,say('Tea for two.'));assert.equal(r.effect,'erase');assert.match(r.next.line,/two cups/);
  assert.equal(play(begin(),say('Are you real?')).next.stage,'word');
  assert.equal(play(word,say('Who are you?')).next.stage,'story');
  assert.equal(play(word,say('Who are you?')).next.word,'marigold');
});
test('desk can connect once to the earlier operator, alternatively skip straight to nine',()=>{
  assert.equal(play(desk,key('9')).effect,'save');
  const echo=play(desk,key('3'));
  assert.equal(echo.sound,'crossing');assert.equal(echo.next.stage,'echo');
  assert.match(echo.next.line,/Do I ever get out/);
  assert.equal(play(desk,say('Put her through')).next.stage,'echo');
  assert.equal(play(echo.next,key('#')).next.stage,'echo');
  const answer=play(echo.next,say('Make tea for two'));
  assert.match(answer.next.line,/sugars/);assert.equal(answer.next.stage,'ending');
  assert.doesNotMatch(answer.next.line,/Press three/);
  assert.equal(play(answer.next,key('3')).next.stage,'ending');
  const saved=play(answer.next,key('9'));assert.equal(saved.effect,'save');
  assert.equal(saved.next.route,'desk');
  assert.equal(play(play(choice,key('1')).next,key('3')).next.stage,'ending');
  assert.equal(play(echo.next,key('*')).effect,'erase');
});
test('a private caller can still speak to past Mira without an offer to store anything',()=>{
  const ending=play(choice,key('2'),{},false);
  assert.doesNotMatch(ending.next.line,/nine/);
  const echo=play(ending.next,key('3'),{},false);
  const reply=play(echo.next,key('0'),{},false);
  assert.equal(reply.next.stage,'done');assert.ok(!reply.effect);assert.doesNotMatch(reply.next.line,/nine/);
});
test('Gemini gets a bounded callback from this call, never the previous transcript or a new ticket field',async()=>{
  const act=actor({apiKey:'fixture',request:async(url,options)=>{
    const data=JSON.parse(JSON.parse(options.body).contents[0].parts[0].text);
    assert.equal(data.thread,'compass');assert.equal(data.stoppedAt,'three');
    assert.doesNotMatch(JSON.stringify(data),/Your brother left you/);
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({
      intent:'desk',line:'I will board.'})}]}}]});
  }});
  const reply=play(choice,say('stay'),await act(choice,'stay'));
  assert.equal(reply.next.route,'desk');assert.doesNotMatch(reply.next.line,/I will board/);
  assert.equal(begin(reply.next).thread,undefined);assert.equal(begin(reply.next).mark,undefined);
});
test('same four notes on different instruments at midnight and dawn, no word in any URL',()=>{
  const notes=tuneNotes(motif('marigold'));
  assert.notDeepEqual(tuneNotes(motif('lantern')),notes);
  assert.equal(notes.length,4);
  assert.equal(tuneName(choice).split('-')[1],tuneName(morning).split('-')[1]);
  assert.notDeepEqual(sound(tuneName(choice)),sound(tuneName(morning)));
  for(const name of cues){
    const wav=Buffer.from(sound(name));
    assert.doesNotMatch(name,/marigold|lantern/);
    assert.equal(wav.readUInt32LE(24),8000);
    let peak=0;for(let i=44;i<wav.length;i+=2)peak=Math.max(peak,Math.abs(wav.readInt16LE(i)));
    assert.ok(peak>1500 && peak<32767,name+' peak '+peak);
    assert.ok(Math.abs(wav.readInt16LE(wav.length-2))<150);
  }
});
test('board pairing codes are write-only, single use, bounded and isolated to the caller',()=>{
  let at=10;const boards=createBoards(()=>at);
  const a=boards.create(),b=boards.create();
  assert.equal(boards.read(a.code),null);assert.equal(boards.connect(a.code,'first'),true);
  assert.equal(boards.connect(a.code,'other'),false);
  assert.equal(boards.connect(b.code,'first'),false);
  boards.record('first',{event:'paired',stage:'word',word:'secret',phone:'+12345',speech:'private'});
  boards.record('other',{stage:'ending',route:'train'});
  assert.doesNotMatch(JSON.stringify(boards.read(a.token)),/first|secret|private|12345|train/);
  assert.deepEqual(boards.read(b.token),{paired:false,events:[]});
  at+=120000;assert.equal(boards.connect(b.code,'other'),false);
  boards.record('first',{event:'disconnected'});at+=60000;
  assert.equal(boards.read(a.token),null);
  for(let i=0;i<64;i++)assert.ok(boards.create());
  assert.equal(boards.create(),null);at+=120000;assert.ok(boards.create());
});
test('pairing digits cannot set a story word, start a model request, or accidentally save',async t=>{
  let called=0;const out=[],logs=[];
  const c=connectCall({send:m=>out.push(m),origin:'',pair:code=>code==='109293',
    act:async()=>{called++;},report:e=>logs.push(e)});
  t.after(()=>c.close());c.start();
  for(const d of '71#7109293')await c.receive(press(d));
  assert.equal(logs.at(-1).event,'paired');assert.equal(logs.at(-1).stage,'word');
  assert.equal(called,0);assert.match(out.at(-1).token,/Board connected/);
  await c.receive(prompt('marigold'));assert.equal(logs.at(-1).stage,'story');
  assert.doesNotMatch(JSON.stringify(logs),/109293|marigold/);
});
test('a word offered as a question is accepted and a question about the speaker is answered',()=>{
  assert.equal(play(begin(),say('How about marigold?')).next.word,'marigold');
  assert.equal(play(begin(),say('Paper boat?')).next.word,'paper boat');
  assert.equal(play(begin(),say('Which one?')).next.stage,'word');
  assert.equal(play(begin(),say('Who are you?')).next.stage,'word');
  assert.equal(needsAI(choice,say('take the train')),false);
  assert.equal(needsAI(choice,say('take the train because you deserve to see the ocean')),true);
});
test('words in the preamble cannot become a false interruption mark',()=>{
  for(const prose of ['I made two cups.', 'The clock says five.', 'Two of us can hear it.', 'Press zero.', 'Five. Four. Three. Two. One.'])
    assert.equal(countMark(prose),'');
  assert.equal(countMark('Three.'),'three');
  assert.equal(countMark('Press zero. Five. <break time="700ms"/> Four.'),'four');
});
test('new partial speech revokes a pending actor without acting on an unfinished sentence',async t=>{
  let resolve,signal,attempts=0;const out=[],events=[];
  const c=connectCall({send:m=>out.push(m),origin:'',report:e=>events.push(e),
    act:(_,__,s)=>new Promise(done=>{attempts++;resolve=done;signal=s;})});
  t.after(()=>c.close());c.start();
  await c.receive(prompt('marigold'));
  const pending=c.receive(prompt('It was a mistake.'));
  const size=out.length;
  await c.receive({...prompt('Actually'),last:false});
  assert.ok(signal.aborted);
  resolve({line:'Old reply.'});await pending;
  assert.equal(attempts,1);assert.equal(out.length,size);assert.equal(events.at(-1).stage,'story');
  await c.receive(press('0'));assert.equal(events.at(-1).stage,'count');
  assert.doesNotMatch(out.at(-1).token,/Old reply/);
});
