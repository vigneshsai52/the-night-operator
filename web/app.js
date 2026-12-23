const byId=id=>document.getElementById(id);
const actions=byId('actions'), line=byId('line'), note=byId('note'), form=byId('form'), reply=byId('utterance');
const synth=window.speechSynthesis;
let state=null,saved=null,audioOn=true,audioPlayer=null,runId=0,windowOpen=false,timer,playing=false;
let monitorKey='',poller,spokenNumber='';
const countdown='Five. Four. Three. Two. One.';
const btn=(title,fn,primary=false)=>{
  const b=document.createElement('button');
  b.className=primary?'primary':'chip';b.textContent=title;b.onclick=fn;
  actions.append(b);return b;
};
function stopVoice(){
  runId++;clearTimeout(timer);synth?.cancel();windowOpen=false;spokenNumber='';
  if(audioPlayer){audioPlayer.pause();URL.revokeObjectURL(audioPlayer.src);audioPlayer=null;}
}
function voice(text,after,delay){
  const id=runId;
  let complete=false,guard;
  const done=()=>{clearTimeout(guard);if(!complete && runId===id) {complete=true;after?.();}};
  const fallback=()=>{clearTimeout(guard);guard=setTimeout(done,delay??80);};
  if(!audioOn||!synth||!window.SpeechSynthesisUtterance) return fallback();
  const sentence=new SpeechSynthesisUtterance(text);
  const voices=synth.getVoices().filter(v=>v.lang.startsWith('en'));
  const chosen=voices.find(v=>/Samantha|Serena|Zira|Jenny|Ava/.test(v.name));
  if(chosen) sentence.voice=chosen;
  sentence.lang='en-US';sentence.rate=.97;sentence.pitch=.96;
  sentence.onend=done;sentence.onerror=fallback;
  guard=setTimeout(done,delay===undefined?16000:Math.max(1800,delay));
  try {synth.speak(sentence);} catch {fallback();}
}
function effect(name,after){
  if(!audioOn || !name) return after();
  const id=runId;
  const src=URL.createObjectURL(new Blob([sound(name)],{type:'audio/wav'}));
  const player=audioPlayer=new Audio(src);
  let finished=false;
  const done=()=>{
    if(finished) return;finished=true;URL.revokeObjectURL(src);
    if(id===runId){audioPlayer=null;after();}
  };
  player.onended=done;player.onerror=done;
  player.play().catch(done);setTimeout(done,2050);
}
function ticket(s){
  const past=['ending','done'].includes(s.stage)&&s.route;
  const stamp=byId('stubMark');
  stamp.hidden=!s.mark;
  stamp.textContent=s.mark ? (s.route==='train'?'Seat ':s.route==='desk'?'Ext. ':'Stopped at ')+s.mark : '';
  byId('stage').textContent=stages[s.stage]||'Night desk';
  const washed=s.morning && s.stage==='done' && !document.body.classList.contains('onBoard');
  byId('word').textContent=washed?'—':s.word||'—';
  byId('loop').textContent=String(1+(s.misses||0)).padStart(2,'0');
  byId('time').textContent=s.morning?'06:01':past?'00:01':['choice','echo'].includes(s.stage)?'00:00':'23:59';
  byId('minuteHand').setAttribute('transform','rotate('+({'06:01':6,'00:01':6,'00:00':0,'23:59':-6})[byId('time').textContent]+')');
  document.body.classList.toggle('train',s.route==='train');
  document.body.classList.toggle('morning',!!s.morning);
  document.body.classList.toggle('crossed',s.stage==='echo');
  byId('hourHand').setAttribute('transform','rotate('+(s.morning?180:0)+')');
}
function showLine(t){
  line.textContent=t;line.classList.toggle('long',t.length>145);
}
function answer(){
  if(saved && saved.expires<=Date.now()) saved=null;
  playing=true;state=begin(saved);render(saved?tuneName(state):undefined);
}
function ready(){
  stopVoice();playing=false;state=null;ticket(begin());
  byId('label').textContent=saved?'Return call':'Incoming call';
  showLine(saved?'The line is open again. Will Mira still remember your word?':'Every midnight, the station bell rings and Mira forgets you. Can you make her remember?');
  form.hidden=true;actions.replaceChildren();
  const call=btn(saved?'Call back':'Pick up the phone',answer,true);
  call.insertAdjacentHTML('afterbegin','<svg aria-hidden="true"><use href="#handset"/></svg>');
  if(phone)btn('Follow a live call',openBoard);
  note.textContent='Play with sound or text. No microphone needed.';
  byId('reset').hidden=!saved;
}
function sendTurn(e){
  if(!state) return;
  const result=play(state,{...e,cut:windowOpen && !!e.speech,mark:spokenNumber});
  if(result.effect==='save') saved={word:result.next.word,route:result.next.route,expires:Date.now()+86400000};
  if(result.effect==='erase') saved=null;
  state=result.next;render(result.sound==='release'?tuneName(state):result.sound);
}
function startCount(){
  const id=runId, text=state.line.slice(0,-countdown.length);
  showLine(text);
  note.textContent='Wait for five, then interrupt before one.';
  const skip=btn('Start countdown',()=>{stopVoice();startNumbers();});
  btn('Skip with 0',()=>sendTurn({digit:'0'}));
  function startNumbers(){
    actions.replaceChildren();
    const sequence=runId;
    let n=5;
    const cut=btn('Interrupt · “'+state.word+'”',()=>sendTurn({speech:state.word}),true);
    const key=btn('Press 0',()=>sendTurn({digit:'0'}));
    const tick=()=>{
      if(sequence!==runId) return;
      windowOpen=n>1;spokenNumber=['','','two','three','four','five'][n];
      if(n===1) {
        showLine('One. The clock turns back.');
        note.textContent='Try again. You can also press 0 during the countdown.';
        cut.remove();key.remove();form.hidden=true;
        btn('Try the loop again',()=>sendTurn({}),true);voice('One.');return;
      }
      showLine(['','','Two…','Three…','Four…','Five…'][n]);
      byId('label').textContent='Break the loop  /  '+n;
      note.textContent='Now! Say the word by tapping Interrupt or typing it below.';
      const num=n--;
      voice(String(num),()=>{if(sequence===runId) timer=setTimeout(tick,680);},450);
    };
    tick();
  }
  voice(text,()=>{if(id===runId && skip.isConnected) startNumbers();},audioOn?undefined:4000);
}
function render(soundName){
  stopVoice();ticket(state);actions.replaceChildren();
  byId('reset').hidden=false;reply.value='';reply.placeholder='Type your reply…';
  byId('label').textContent='Mira  /  '+stages[state.stage];
  form.hidden=['ending','done'].includes(state.stage);
  const offer=(caption,speech=caption)=>btn(caption,()=>sendTurn({speech}));
  const key=(caption,digit,primary=false)=>btn(caption,()=>sendTurn({digit}),primary);
  const display=state.line.replace('Press nine to save our word and choice for a day. Call back from this number.',
    'Tap nine to save our word, then call back in this tab.').replace('Press three','Tap three');
  showLine(display);note.textContent='';
  switch(state.stage){
    case 'word':
      offer('Paper boat');offer('Marigold');offer('Lantern');
      reply.placeholder='Or invent a word…';note.textContent='Choose a suggestion or type a word of your own.';break;
    case 'story':
      offer('You’re in a loop','You are stuck in a loop.');
      offer('Your brother left it','Your brother wrote it there so you could find your way home.');
      offer('What time is it?');
      note.textContent='Explain the handwriting to Mira.';break;
    case 'count':
      showLine(state.line.slice(0,-countdown.length));
      reply.placeholder='Type “'+state.word+'” during the count…';
      effect(soundName,startCount);return;
    case 'choice':
      key('1 · Board the train','1',true);key('2 · Stay at the desk','2');
      offer('What do you want?');
      note.textContent=state.mark?'The number you stopped at follows Mira. Choose her ending.':'Your choice changes the ending.';break;
    case 'echo':
      offer('You make it to morning','Yes. You make it to morning.');
      offer('Put the kettle on','Make tea for both of you.');
      note.textContent='You’re speaking to the Mira who is still at midnight.';break;
    case 'ending':
      if(state.route==='desk'&&!state.bridged)key('3 · Connect the other line','3',true);
      key('9 · Remember me','9',state.route!=='desk'||state.bridged);btn('Hang up',ready);
      note.textContent='Rehearsal memory lasts in this tab until refresh or 24 hours.';break;
    case 'return':
      offer('Go see the sea');
      if(state.route==='desk')offer('Make tea for two');else offer('Get some sleep');
      offer('Do you remember me?');
      note.textContent='A final reply clears the word.';break;
    case 'done':
      btn(saved?'Hang up & call back':'Play again',answer,true);btn('Hang up',ready);
      note.textContent=saved?'Your next call opens with the ending you chose.':'The line goes quiet.';break;
  }
  effect(soundName,()=>voice(display));
}
form.onsubmit=ev=>{ev.preventDefault();const speech=reply.value.trim();if(speech) sendTurn({speech});};
document.addEventListener('keydown',e=>{
  if(!state || e.repeat || e.altKey || e.ctrlKey || e.metaKey || byId('help').open || e.target.tagName==='INPUT')return;
  const keys={word:'0',story:'0',count:'0',choice:'12',ending:'39',echo:'0',return:'0'};
  if(keys[state.stage]?.includes(e.key)){e.preventDefault();sendTurn({digit:e.key});}
});
byId('reset').onclick=()=>{saved=null;ready();};
byId('audio').onclick=()=>{
  audioOn=!audioOn;
  byId('audio').querySelector('use').setAttribute('href',audioOn?'#volume':'#mute');
  byId('audio').querySelector('span').textContent=audioOn?'Sound on':'Sound off';
  byId('audio').setAttribute('aria-label',audioOn?'Mute sound':'Enable sound');
  if(playing) render();
};
byId('audio').setAttribute('aria-label','Mute sound');
byId('how').onclick=()=>{if(playing)stopVoice();byId('help').showModal();};
byId('closeHelp').onclick=()=>byId('help').close();
byId('help').onclose=()=>{if(playing)render();};
byId('watch').hidden=!served;
byId('watch').onclick=()=>{
  if(!monitorKey){byId('unlock').showModal();return;}
  location.reload();
};
byId('cancelLogin').onclick=()=>byId('unlock').close();
async function poll(){
  try{
    const res=await fetch('/events',{headers:{Authorization:'Bearer '+monitorKey},cache:'no-store'});
    if(!res.ok) throw Error('Access denied. Verify the monitor key and server configuration.');
    const rows=await res.json();
    if(byId('unlock').open) byId('unlock').close();
    stopVoice();playing=false;form.hidden=true;byId('reset').hidden=true;
    byId('watch').textContent='Leave live view';byId('audio').hidden=true;byId('how').hidden=true;
    byId('label').textContent='Phone line  /  live events';
    byId('mode').textContent='ConversationRelay · Events from the most recent session';
    byId('inkLabel').textContent='CALL SESSION';
    const latest=rows.at(-1)?.id;
    const events=rows.filter(e=>e.id===latest);
    const s=events.filter(e=>e.stage).at(-1);
    const route=events.filter(e=>e.route).at(-1)?.route;
    ticket({stage:s?.stage||'word',word:latest||'—',route,misses:events.filter(e=>e.misses!=null).at(-1)?.misses});
    showLine(events.length ? (events.at(-1).event==='disconnected'?'Line closed':stages[s?.stage]||'Connecting'):'Waiting for the next call…');
    actions.replaceChildren();
    const list=document.createElement('div');list.style.width='100%';actions.append(list);
    for (const item of events.slice(-5).reverse()){
      const row=document.createElement('div');row.className='feed';
      const label=document.createElement('b');label.textContent=new Date(item.at).toLocaleTimeString()+'  ';
      row.append(label, [item.event,item.inWindow?'at '+item.mark:'',item.source,item.reason,item.model,
        item.serverMs!=null?item.serverMs+' ms':'',item.stage?stages[item.stage]:'',item.code].filter(Boolean).join(' · '));
      list.append(row);
    }
    note.textContent='Timing runs from final input to server reply. Phone audio latency is excluded.';
    poller=setTimeout(poll,750);
  } catch(err){
    if(byId('unlock').open) {byId('loginStatus').textContent=err.message;monitorKey='';}
    else {note.textContent='Connection lost. Retrying…';poller=setTimeout(poll,3000);}
  }
}
byId('login').onsubmit=ev=>{ev.preventDefault();monitorKey=byId('secret').value;byId('secret').value='';clearTimeout(poller);poll();};
ready();

// Pair one actual phone session. The browser never simulates a live event.
let boardToken='',boardTimer,boardEpoch=0;
const boardHeaders=()=>({'X-Night-Board':'1',Authorization:'Bearer '+boardToken});
function forgetBoard(){
  boardEpoch++;
  clearTimeout(boardTimer);
  if(boardToken)fetch('/board',{method:'DELETE',headers:boardHeaders(),keepalive:true}).catch(()=>{});
  boardToken='';byId('pin').textContent='';
}
function boardMode(active){
  document.body.classList.toggle('onBoard',active);
  byId('board').hidden=!active;
  byId('actions').hidden=byId('audio').hidden=byId('how').hidden=active;
  byId('watch').hidden=active||!served;
  byId('reset').hidden=active||!saved;
  byId('inkLabel').textContent=active?'PHONE LINE':'WORD ON HER HAND';
  byId('mode').textContent=active?'Twilio ConversationRelay · Single call':'Browser rehearsal · Scripted responses';
}
function boardExpired(message){
  forgetBoard();
  byId('label').textContent='Board offline';
  byId('pin').hidden=byId('evidence').hidden=true;
  byId('retryBoard').hidden=false;
  showLine(message);
  byId('boardHelp').textContent='Closing the board never ends a phone call.';
}
function displayEvents(events){
  const last=events.at(-1), ended=last.event==='disconnected';
  const latest=events.findLast(e=>e.misses!=null) || last;
  const since=events.findLastIndex(e=>e.stage==='word' && e.event==='erase');
  const segment=events.slice(Math.max(0,since));
  const ai=segment.findLast(e=>['model','fallback'].includes(e.source));
  const {stage,misses,route,stoppedAt:mark}=latest;
  const morning=segment.some(e=>e.stage==='return');
  const headlines={
    word:'Mira is waiting for a word.',story:'The bell rang. The ink survived.',
    count:misses?'The minute started over.':'Can you stop her before one?',
    choice:mark?'You stopped her at '+mark+'.':'Midnight. The bell is silent.',
    ending:route==='desk'?'A second phone is ringing.':'Mira caught the last train.',
    echo:'You’re through to one minute ago.',return:'Mira remembers you.',
    done:latest.event==='save'?'One ticket saved for tomorrow.':latest.event==='erase'?'Morning. The ink has washed off.':'The line is quiet.'
  };
  let title=headlines[stage]||'The night desk';
  if(stage==='ending' && segment.some(e=>e.stage==='echo'))title='Two minutes of Mira, on one line.';
  if(last.event==='interrupt')title=last.inWindow?'Interrupted at '+last.mark+'. Listening…':'Mira is listening…';
  if(latest.event==='memory unavailable' || last.event==='memory unavailable')title='Memory could not be confirmed.';
  if(ended && stage!=='done')title='The line is quiet.';
  byId('label').textContent=ended?'Phone call ended':'Live phone call';
  if(line.textContent!==title)showLine(title);
  const label=ended?'Closed':stage==='done'?'Closing':'Connected';
  ticket({stage,word:label,route,mark,misses,morning});
  byId('pin').hidden=true;
  byId('evidence').hidden=false;
  const path=morning ? [['return','Morning'],['done','Close']] :
    [['word','Desk'],['story','Bell'],['count','Count'],['choice','Choice'],['ending',route==='desk'?'Stay':route==='train'?'Train':'Route'],
      ...(segment.some(e=>e.stage==='echo')?[['echo','Past']]:[]),['done','Close']];
  const position=path.findIndex(([scene])=>scene===stage);
  byId('path').replaceChildren(...path.map(([scene,label],i)=>{
    const li=document.createElement('li');li.textContent=label;
    li.className=scene==='echo'&&stage==='ending'?'passed':i<position?'passed':i===position?'now':'';
    if(i===position)li.setAttribute('aria-current','step');
    return li;
  }));
  byId('inputKind').textContent=last.event==='interrupt'?'Interruption':
    latest.source==='keypad'?'Keypad':latest.source?'Speech':'Connected';
  byId('elapsed').textContent=latest.serverMs==null?'—':latest.serverMs+' ms';
  byId('engine').textContent=!ai?'—':ai.source==='model'?'Gemini':'Local fallback';
  byId('boardHelp').textContent='Timing covers final input to server reply. Phone audio delay is excluded.';
  byId('retryBoard').hidden=!ended;
  return ended;
}
async function readBoard(epoch){
  if(epoch!==boardEpoch)return;
  try{
    const response=await fetch('/board',{headers:boardHeaders(),cache:'no-store',signal:AbortSignal.timeout(5500)});
    if(epoch!==boardEpoch)return;
    if(response.status===401)return boardExpired('That pairing has expired.');
    if(!response.ok)throw Error();
    const data=await response.json();
    if(epoch!==boardEpoch)return;
    note.textContent='';
    if(data.paired && data.events.length && displayEvents(data.events))return;
    boardTimer=setTimeout(()=>readBoard(epoch),data.paired?700:1500);
  }catch{
    if(epoch!==boardEpoch)return;
    note.textContent='Connection interrupted. Waiting for the board…';
    boardTimer=setTimeout(()=>readBoard(epoch),2500);
  }
}
async function openBoard(){
  if(!phone)return;
  stopVoice();forgetBoard();boardMode(true);
  const epoch=boardEpoch;
  ticket({...begin(),word:'Waiting'});
  byId('label').textContent='Pair a phone call';
  byId('pin').hidden=byId('evidence').hidden=byId('retryBoard').hidden=true;
  showLine('Opening a private board…');
  byId('boardHelp').textContent=note.textContent='';
  try{
    const response=await fetch('/board',{method:'POST',headers:{'X-Night-Board':'1'},signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error();
    const {code,token}=await response.json();
    if(epoch!==boardEpoch)return;
    boardToken=token;
    showLine('Call the project number. During the greeting, press 7, then enter these six digits.');
    byId('pin').hidden=false;
    byId('pin').textContent=code.slice(0,3)+' '+code.slice(3);
    byId('boardHelp').textContent='Use your own code within two minutes. This board shows scenes and timing only. It cannot dial a number or play call audio.';
    readBoard(epoch);
  }catch{if(epoch===boardEpoch)boardExpired('No board available. Try again shortly.');}
}
byId('exitBoard').onclick=()=>{forgetBoard();boardMode(false);ready();};
byId('retryBoard').onclick=openBoard;
window.addEventListener('pagehide',forgetBoard);
window.addEventListener('pageshow',e=>{
  if(e.persisted && document.body.classList.contains('onBoard'))boardExpired('Open a new board to follow a call.');
});
