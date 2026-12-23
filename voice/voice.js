'use strict';
const $=id=>document.getElementById(id);
const Recognition=window.SpeechRecognition || window.webkitSpeechRecognition;
const synth=window.speechSynthesis;
const scenes={word:'The night desk',story:'The first bell',count:'Break the loop',choice:'The last train',
  ending:'One minute past',echo:'The other line',return:'The next morning',done:'Line closed'};
const numbers=['five','four','three','two','one'];
const memoryKey='night-operator.voice.ticket.v1';
const initial=$('line').textContent;
let ws, turn, edition=0, mic=false, speaker=true, recognition, recTimer, cutTimer, onset='';
let mark='', counting=false, waiting=false, busy=false, restarts=0, closedLoop='', memo, ctx, rain, effect;
let lastModel='', micIssue='', voiceIssue='', storageIssue='', lastInput='', capture=false;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function label(text,mode=''){
  $('label').textContent=text;
  $('label').dataset.mode=mode;
}
function showIssue(){
  $('problem').textContent=[micIssue,voiceIssue,storageIssue].filter(Boolean).join(' ');
  $('problem').hidden=!$('problem').textContent;
}
function save(ticket){
  memo=ticket;
  try{
    if(ticket)localStorage.setItem(memoryKey,JSON.stringify(ticket));
    else localStorage.removeItem(memoryKey);
    storageIssue='';
  }catch{storageIssue='Browser storage is unavailable. A saved word can only last in this open tab.'}
  showIssue();
}
function ticket(){
  if(memo===undefined){
    try{memo=JSON.parse(localStorage.getItem(memoryKey))}catch{memo=null}
  }
  if(memo && (!(memo.expires>Date.now()) || typeof memo.word!=='string' ||
      !/^[a-z -]{2,32}$/.test(memo.word) || !['train','desk'].includes(memo.route)))save(null);
  return memo;
}
function status(){
  $('mode').textContent='Browser rehearsal'+(lastModel?' · '+lastModel:' · No phone call');
  $('listen').setAttribute('aria-pressed',String(mic));
  $('listen').querySelector('span').textContent=mic?'Mute mic':'Use mic';
  $('listen').hidden=!Recognition || turn?.stage==='ending' || turn?.stage==='done';
  $('reset').hidden=!ws&&!ticket();
  showIssue();
}
function setLine(text){
  $('line').textContent=text;
  $('line').classList.toggle('long',text.length>115);
}
function updateTicket(scene,word,misses,stamp=''){
  $('stage').textContent=scenes[scene] || scenes.word;
  $('word').textContent=word||'—';
  $('loop').textContent=String((misses||0)+1).padStart(2,'0');
  $('stamp').textContent=stamp;
  $('stamp').hidden=!stamp;
  const morning=scene==='return'||(scene==='done'&&$('time').textContent==='06:01');
  if(morning && scene==='done')$('word').textContent='—';
  const after=['choice','ending','done'].includes(scene);
  $('time').textContent=morning?'06:01':['choice','echo'].includes(scene)?'00:00':after?'00:01':'23:59';
  $('minuteHand').setAttribute('transform','rotate('+({'06:01':6,'00:01':6,'00:00':0,'23:59':-6})[$('time').textContent]+')');
  $('hourHand').setAttribute('transform','rotate('+(morning?180:0)+')');
  document.body.classList.toggle('morning',morning);
  document.body.classList.toggle('train',turn?.route==='train');
}
function action(text,fn,main=false){
  const b=document.createElement('button');
  b.type='button';b.textContent=text;b.className=main?'primary':'chip';
  b.onclick=fn;$('actions').append(b);
}
function sayBack(text){
  $('heard').hidden=!text;
  $('heard').textContent=text?'You · “'+text+'”':'';
}
function send(packet){
  if(ws?.readyState!==WebSocket.OPEN)return false;
  ws.send(JSON.stringify(packet));return true;
}

// A quiet platform bed. Web Audio runs only after a gesture and never reads the mic.
const buffers={};
function audioOn(){
  try{
    if(!speaker||!window.AudioContext)return;
    ctx??=new AudioContext();
    ctx.resume().catch(()=>{});
    for(const cue of ['train','bell','ring','release','clock','crossing']){
      const path='/sounds/'+cue+'.wav';
      buffers[path]??=fetch(path).then(r=>r.arrayBuffer()).then(b=>ctx.decodeAudioData(b)).catch(()=>null);
    }
    if(rain)return;
    const buffer=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate);
    const data=buffer.getChannelData(0);
    let sample=0;
    for(let i=0;i<data.length;i++){
      sample=.94*sample+.06*(Math.random()*2-1);
      data[i]=sample*.065;
    }
    rain=ctx.createBufferSource();rain.buffer=buffer;rain.loop=true;
    rain.connect(ctx.destination);rain.start();
  }catch{/* Captions and speech continue without sound effects. */}
}
function quiet(){
  synth?.cancel();
  if(effect){try{effect.stop()}catch{}effect=null}
}
function stopBed(){
  if(rain){rain.stop();rain.disconnect();rain=null}
}
async function cue(source,n){
  if(!speaker||!ctx)return;
  if(/^\/sounds\/(?:ink|dawn)-\d{1,2}\.wav$/.test(source))
    buffers[source]??=fetch(source).then(r=>r.arrayBuffer()).then(b=>ctx.decodeAudioData(b)).catch(()=>null);
  if(!buffers[source])return;
  const buf=await buffers[source];
  if(!speaker || !buf || n!==edition)return;
  effect=ctx.createBufferSource();effect.buffer=buf;
  effect.connect(ctx.destination);effect.start();
  await pause(/ink-|dawn-/.test(source)?970:source.includes('bell')?840:620);
}
function speak(text,n,started){
  if(n!==edition || onset)return Promise.resolve();
  if(!speaker||!synth||!window.SpeechSynthesisUtterance){
    if(speaker){voiceIssue='Speech playback is unavailable. Follow the captions.';showIssue()}
    started?.();
    return pause(started?240:Math.min(2300,text.length*17));
  }
  return new Promise(resolve=>{
    const part=new SpeechSynthesisUtterance(text);
    const voices=synth.getVoices().filter(v=>/^en[-_]/i.test(v.lang));
    const preferred=voices.find(v=>v.localService && /zira|heera|samantha|hazel|veena|aria|susan/i.test(v.name))
      || voices.find(v=>/zira|heera|samantha|hazel|veena|aria|susan|english female/i.test(v.name))
      || voices.find(v=>v.localService) || voices[0];
    if(preferred)part.voice=preferred;
    part.lang=preferred?.lang || 'en-US';part.rate=started ? .87 : .99;
    let begun=false,finished=false;
    function begin(){
      if(begun||finished||n!==edition||onset)return;
      begun=true;started?.();
    }
    function complete(error){
      if(finished)return;
      clearTimeout(guard);
      if(n===edition && !onset && speaker){
        begin();
        if(error){
          voiceIssue='Mira’s voice is unavailable. Follow the captions or turn sound back on to retry.';
          speaker=false;paintSound();stopBed();showIssue();
        }
      }
      finished=true;resolve();
    }
    // A missing OS voice must never hang a scene.
    let guard=setTimeout(()=>{complete(true);if(n===edition&&!onset)synth.cancel()},4200);
    part.onstart=()=>{
      if(finished||n!==edition||onset)return;
      begin();clearTimeout(guard);
      guard=setTimeout(()=>{complete(true);if(n===edition&&!onset)synth.cancel()},Math.max(3500,text.split(/\s+/).length*800+3000));
    };
    part.onend=()=>complete(false);
    part.onerror=e=>complete(!['canceled','interrupted'].includes(e.error));
    try{synth.resume();synth.speak(part)}catch{complete(true)}
  });
}
function paintSound(){
  const text=speaker?'Sound on':'Sound off';
  $('audio').querySelector('use').setAttribute('href',speaker?'#volume':'#mute');
  $('audio').querySelector('span').textContent=text;
  $('audio').setAttribute('aria-label',text);
  $('audio').setAttribute('aria-pressed',String(speaker));
}
function disarm(){
  clearTimeout(recTimer);
  const old=recognition;recognition=null;
  if(old)try{old.abort()}catch{}
}
function cancelPlayback(){
  edition++;
  clearTimeout(cutTimer);disarm();
  onset='';mark='';waiting=counting=false;
  quiet();
  $('count').hidden=true;
}
function micOff(message=''){
  mic=false;disarm();micIssue=message;
  if(waiting&&!onset)label(counting?'Interrupt before one':'Your turn');
  status();
}
function drawCount(at,caught=false){
  [...$('count').children].forEach((el,i)=>{
    el.className=i<at?'past':i===at?'current'+(caught?' caught':''):'';
  });
}
function markCut(){
  if(!mark || onset || !counting || busy)return;
  onset=mark;
  send({type:'cut',mark:onset});
  quiet();
  drawCount(numbers.indexOf(onset),true);
  label('Heard at '+onset,'listen');
  const n=edition;
  cutTimer=setTimeout(()=>{
    if(n===edition && onset)reply({type:'key',digit:'#'});
  },7300);
}
function listen(n){
  if(n!==edition||!waiting||!mic||!Recognition||recognition||busy||onset)return;
  let rec;
  try{rec=new Recognition()}catch{return micOff('Voice input is unavailable. Type your reply below.')}
  recognition=rec;rec.lang=$('lang').value;rec.continuous=false;
  rec.interimResults=true;rec.maxAlternatives=1;
  const live=()=>recognition===rec && n===edition && !busy && mic;
  const startTime=performance.now();
  rec.onstart=()=>{if(live() && !counting)label('Listening','listen')};
  rec.onspeechstart=()=>{if(live())markCut()};
  rec.onresult=e=>{
    if(!live())return;
    let text='',final=true;
    for(let i=0;i<e.results.length;i++){
      text+=e.results[i][0].transcript+' ';
      final=final && e.results[i].isFinal;
    }
    text=text.trim().slice(0,240);
    if(!text)return;
    if(counting && !mark && !onset)return;
    markCut();sayBack(text);
    if(final)reply({type:'answer',speech:text});
  };
  rec.onerror=e=>{
    if(!live() || ['no-speech','aborted'].includes(e.error))return;
    const advice={
      'not-allowed':'Microphone permission is off. Allow it in Chrome’s site settings, then choose Use mic.',
      'service-not-allowed':'Speech recognition is blocked. Try desktop Chrome or type below.',
      'audio-capture':'No microphone is available. Check your input device or type below.',
      'network':'The browser speech service is offline. Check your connection, then choose Use mic.',
      'language-not-supported':'Try English (US) under How to play, then choose Use mic.'
    };
    micOff(advice[e.error]||'Speech input stopped. Choose Use mic to retry or type below.');
  };
  rec.onend=()=>{
    if(!live())return;
    recognition=null;
    if(onset || !waiting)return;
    if(performance.now()-startTime<1200)restarts++;else restarts=0;
    if(restarts>2)return micOff('Chrome stopped listening. Check microphone access or type below.');
    clearTimeout(recTimer);
    recTimer=setTimeout(()=>listen(n),180);
  };
  try{rec.start()}catch{micOff('Couldn’t start the mic. Close other voice tabs, then choose Use mic.')}
}

function buildActions(stage){
  $('actions').replaceChildren();
  $('form').hidden=['ending','done'].includes(stage);
  $('repeat').hidden=stage==='done';
  $('buttons').hidden=stage==='done';
  $('utterance').placeholder=({
    word:'Type a word, like marigold…',story:'Why is the word on her hand?',
    count:'Type the word, then press Enter during the count…',choice:'Tell Mira what she should do…',
    return:'Give Mira a plan for today…'
  })[stage]||'Type your reply…';
  const key=(digit,text,primary=false)=>action(text,()=>reply({type:'key',digit}),primary);
  if(stage==='word')key('0','0 · Use lantern');
  if(stage==='story')action('You’re trapped in a loop',()=>reply({type:'answer',speech:'You’re trapped in a loop. Every night you send me a ticket from tomorrow.'}));
  if(stage==='count'){
    action('0 · Interrupt',()=>reply({type:'key',digit:'0'}),true);
  }
  if(stage==='choice'){
    key('1','1 · Board the train');key('2','2 · Stay at the desk');
  }
  if(stage==='ending'){
    if(turn.route==='desk' && !turn.bridged)key('3','3 · Connect the other line',true);
    key('9','9 · Remember me',true);action('Let it go',()=>hangUp());
  }
  if(stage==='echo')action('You make it to morning',()=>reply({type:'answer',speech:'Yes. You make it to morning. Save a cup of tea for me.'}));
  if(stage==='return')action('Go see the sea',()=>reply({type:'answer',speech:'Take your first morning off and go see the sea.'}));
  if(stage==='done'){
    action(ticket()?'Call back':'Play again',()=>start(capture),true);
    action('Close the line',()=>hangUp());
  }
}
function answerNow(n){
  if(n!==edition || busy || !turn)return;
  waiting=true;label(mic?'Listening':'Your turn',mic?'listen':'');
  if(!mic&&!$('form').hidden&&window.innerWidth>700)$('utterance').focus({preventScroll:true});
  listen(n);
}
async function countdown(n){
  waiting=counting=true;
  $('count').hidden=false;drawCount(-1);
  $('actions').replaceChildren();
  const interrupt=()=>{
    if(mark){
      markCut();reply({type:'answer',speech:turn.word},true);
    } else reply({type:'key',digit:'0'});
  };
  action('Interrupt · '+turn.word,interrupt,true);
  label('Ready…');
  listen(n);
  await pause(mic?620:340);
  for(let i=0;i<numbers.length;i++){
    if(n!==edition || onset)return;
    const word=numbers[i];
    if(word==='one'){
      mark='';waiting=false;disarm();
      label('The bell rings again');
      drawCount(4);
      $('actions').replaceChildren();
      action('Try the count again',()=>reply({type:'key',digit:'#'}),true);
      action('0 · Skip the count',()=>reply({type:'key',digit:'0'}));
      await speak('One.',n);
      return;
    }
    const start=performance.now();
    await speak(word[0].toUpperCase()+word.slice(1)+'.',n,function markStart(){
      mark=word;drawCount(i);
      label(mic?'Say “'+turn.word+'” now':'Interrupt before one','listen');
    });
    if(n!==edition || onset)return;
    await pause(Math.max(560,1450-(performance.now()-start)));
  }
}
function adapt(m){
  let line=m.line.replace('Press nine to save our word and choice for a day. Call back from this number.',
    'Tap nine to save our word for a day, then call back in this browser.');
  if(m.stage==='count')line=line.replace(/ Five\. Four\. Three\. Two\. One\.$/,'');
  return line;
}
async function scene(m){
  const stopped=onset;
  cancelPlayback();
  const n=edition;
  busy=false;turn=m;restarts=0;
  if(Object.hasOwn(m,'ticketChange'))save(m.ticketChange);
  if(m.stage==='word'){closedLoop='';lastInput='';if(!m.source||m.source==='keypad')lastModel=''}
  if(m.stage==='done'||m.stage==='ending')micIssue='';
  if(m.stage==='choice' && stopped)closedLoop='Stopped at '+stopped;
  const engine=m.model ? m.model.replace('gemini-','Gemini ') : 'Gemini';
  if(m.source==='model')lastModel='Last AI turn · '+engine+' · '+m.serverMs+' ms on server';
  if(m.source==='fallback'){
    const causes={timeout:'time limit',http_429:'quota or rate limit',http_503:'busy',http_403:'access denied',
      http_401:'key rejected',network:'network error',bad_line:'line failed checks',incomplete:'incomplete reply',
      invalid_json:'invalid response',bad_intent:'invalid choice',local_limit:'local rate limit',cooldown:'temporary pause'};
    const why=causes[m.reason] || m.reason || 'unavailable';
    lastModel='Local fallback · '+(m.model?engine+' · ':'')+why+' · '+m.serverMs+' ms on server';
  }
  if(m.stage==='done'||m.stage==='ending')mic=false;
  const stamp=m.ticketChange?'Saved for a day':closedLoop;
  updateTicket(m.stage,m.word,m.misses,stamp);
  const line=adapt(m);
  setLine(line);
  sayBack(lastInput);
  buildActions(m.stage);
  $('note').textContent=({
    word:'Give her a short, fictional word. Use headphones for the countdown.',
    story:'Make up a detail. Mira will use it in her reply.',
    count:'Cut in with your word before one. Tap the button or press 0 for an easier route.',
    choice:'Tell her why she should leave or stay. You can change your mind mid-sentence.',
    ending:'Saving keeps only your word and choice in this browser for up to 24 hours.',
    echo:'Speak to the Mira who is still at midnight. Tell her what happens next.',
    return:'This is the morning you gave her. Answer to close the story and erase the ticket.',
    done:ticket()?'Call back here to hear what happened after midnight.':'The line is quiet.'
  })[m.stage];
  status();
  label(speaker?'Mira speaking':'Mira · Night desk');
  if(m.cue)await cue(m.cue,n);
  if(n!==edition)return;
  if(speaker)await speak(line,n);
  if(n!==edition)return;
  if(m.stage==='count')return countdown(n);
  if(m.stage==='done'){stopBed();return label('Line closed')}
  if(m.stage==='ending')return label('Save the word?');
  answerNow(n);
}
function reply(msg,tapped=false){
  if(!turn || busy || turn.stage==='done')return;
  if(msg.type==='answer'){
    if(!msg.speech.trim())return;
    if(turn.stage==='count' && mark)markCut();
    lastInput=tapped?'Tapped “'+msg.speech+'”':msg.speech;
  }else lastInput='';
  // Latch the playback position while we await the engine response.
  const held=onset;
  cancelPlayback();onset=held;busy=true;
  $('utterance').value='';
  $('form').hidden=true;
  $('actions').replaceChildren();
  sayBack(lastInput);label('Mira is thinking…','think');
  if(!send(msg))hangUp('The local line went quiet. Restart the server and call again.');
}
function landing(message=''){
  $('start').hidden=false;$('controls').hidden=true;
  $('call').hidden=!Recognition;
  $('call').querySelector('span').textContent=ticket()?'Call Mira back':'Talk to Mira';
  $('type').className=Recognition?'chip':'primary';
  $('type').lastChild.textContent=Recognition?'Type instead':'Play by typing';
  $('note').textContent=(Recognition?'Use headphones. Your browser may send mic audio to its speech service. ':'Voice input needs a supported browser such as desktop Chrome. ')+
    'Gemini receives story text. Use fictional details.';
  label(ticket()?'Return call':'Incoming call');
  setLine(message||(ticket()?'The sun is up. There’s still ink on Mira’s hand. Will she know your voice?':initial));
  updateTicket('word',ticket()?.word,0,ticket()?'Saved':'');
  status();
}
function release(){
  const old=ws;ws=null;
  if(old)old.close();
  cancelPlayback();stopBed();
  mic=busy=false;turn=null;
  lastInput=closedLoop=micIssue=voiceIssue=lastModel='';
  $('utterance').value='';
  sayBack('');
}
function hangUp(message=''){
  release();document.body.classList.remove('inside');landing(message);
}
async function start(useMic){
  release();
  const n=edition;capture=mic=Boolean(useMic && Recognition);
  document.body.classList.add('inside');
  $('start').hidden=true;$('controls').hidden=false;
  $('actions').replaceChildren();$('buttons').hidden=false;
  $('listen').hidden=true;$('repeat').hidden=true;
  $('form').hidden=true;
  $('note').textContent='Use only made-up details.';
  audioOn();
  label(mic?'Waiting for permission':'Connecting…','think');
  setLine(mic?'Allow microphone access in your browser to speak with Mira.':'Connecting to the night desk…');
  if(mic && navigator.mediaDevices?.getUserMedia){
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      for(const track of stream.getTracks())track.stop();
    }catch{
      if(n!==edition)return;
      micOff('Can’t access the mic. Allow it in Chrome, then choose Use mic. You can also type.');
    }
  }
  if(n!==edition)return;
  const current=ws=new WebSocket('ws://'+location.host+'/line');
  current.onopen=()=>{if(ws===current)send({type:'begin',ticket:ticket()})};
  current.onmessage=e=>{
    if(ws!==current)return;
    const m=JSON.parse(e.data);
    if(m.type==='waiting' && busy)void cue(m.cue,edition);
    if(m.type==='scene')scene(m);
    if(m.type==='end'&&turn?.stage!=='done')hangUp('The line went quiet. Call again when you’re ready.');
  };
  current.onclose=()=>{
    if(ws!==current)return;
    if(turn?.stage==='done'){ws=null;status();return}
    hangUp('The local line closed. Check that the voice server is running, then call again.');
  };
}

$('call').onclick=()=>start(true);
$('type').onclick=()=>start(false);
$('form').onsubmit=e=>{e.preventDefault();reply({type:'answer',speech:$('utterance').value.trim()})};
$('end').onclick=()=>hangUp();
$('repeat').onclick=()=>reply({type:'key',digit:'#'});
$('reset').onclick=()=>{save(null);start(capture)};
$('audio').onclick=()=>{
  speaker=!speaker;voiceIssue='';
  if(!speaker){quiet();stopBed()}else if(ws)audioOn();
  paintSound();showIssue();
};
$('listen').onclick=()=>{
  if(!turn || busy)return;
  if(mic){capture=false;micOff();return}
  mic=capture=true;micIssue='';restarts=0;status();
  if(waiting){label('Listening','listen');listen(edition)}
};
$('how').onclick=()=>{
  if(mic)micOff('Mic paused while you read. Choose Use mic to resume.');
  $('help').showModal();
};
$('closeHelp').onclick=()=>$('help').close();
document.addEventListener('keydown',e=>{
  if(!turn||busy||e.repeat||e.altKey||e.ctrlKey||e.metaKey||$('help').open)return;
  if(e.target.tagName==='INPUT'&&($('utterance').value||e.key!=='0'))return;
  if(e.key==='*'){$('reset').click();return}
  const valid={word:'0#',story:'0#',count:'0#',choice:'12#',ending:'39#',echo:'09#',return:'0#'};
  if(valid[turn.stage]?.includes(e.key)){e.preventDefault();reply({type:'key',digit:e.key})}
});
window.addEventListener('pagehide',()=>hangUp());
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && mic)micOff('Mic paused when you switched tabs. Choose Use mic to resume.');
});
landing();
