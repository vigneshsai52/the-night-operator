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
  byId('stage').textContent=stages[s.stage]||'Night desk';
  byId('word').textContent=s.word||'—';
  byId('loop').textContent=String(1+(s.misses||0)).padStart(2,'0');
  byId('time').textContent=s.stage==='return'?'06:12':past?'00:01':s.stage==='choice'?'00:00':'23:59';
  byId('minuteHand').setAttribute('transform','rotate('+({'06:12':72,'00:01':6,'00:00':0,'23:59':-6})[byId('time').textContent]+')');
  document.body.classList.toggle('train',s.route==='train');
  document.body.classList.toggle('morning',s.stage==='return');
}
function showLine(t){
  line.textContent=t;line.classList.toggle('long',t.length>145);
}
function answer(){
  if(saved && saved.expires<=Date.now()) saved=null;
  playing=true;state=begin(saved);render();
}
function ready(){
  stopVoice();playing=false;state=null;ticket(begin());
  byId('label').textContent=saved?'Return call':'Incoming call';
  showLine(saved?'The line is open again. Will Mira still remember your word?':'Every midnight, the station bell rings and Mira forgets you. Can you make her remember?');
  form.hidden=true;actions.replaceChildren();
  const call=btn(saved?'Call back':'Pick up the phone',answer,true);
  call.insertAdjacentHTML('afterbegin','<svg aria-hidden="true"><use href="#handset"/></svg>');
  note.textContent='Play with sound or text. No microphone needed.';
  byId('reset').hidden=!saved;
}
function sendTurn(e){
  if(!state) return;
  const result=play(state,{...e,cut:windowOpen && !!e.speech,mark:spokenNumber});
  if(result.effect==='save') saved={word:result.next.word,route:result.next.route,expires:Date.now()+86400000};
  if(result.effect==='erase') saved=null;
  state=result.next;render(result.sound);
}
function startCount(){
  const id=runId, text=state.line.slice(0,-countdown.length);
  showLine(text);
  note.textContent='Wait for five, then interrupt before one.';
  const skip=btn('Start countdown',()=>{stopVoice();startNumbers();});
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
      note.textContent='Now! Say the word by tapping Interrupt or typing it below.';
      const num=n--;
      voice(String(num),()=>{if(sequence===runId) timer=setTimeout(tick,680);},450);
    };
    tick();
  }
  voice(text,()=>{if(id===runId && skip.isConnected) startNumbers();},2450);
}
function render(soundName){
  stopVoice();ticket(state);actions.replaceChildren();
  byId('reset').hidden=false;reply.value='';reply.placeholder='Type your reply…';
  byId('label').textContent='Mira  /  '+stages[state.stage];
  form.hidden=['ending','done'].includes(state.stage);
  const offer=(caption,speech=caption)=>btn(caption,()=>sendTurn({speech}));
  const key=(caption,digit,primary=false)=>btn(caption,()=>sendTurn({digit}),primary);
  showLine(state.line);note.textContent='';
  switch(state.stage){
    case 'word':
      offer('Paper boat');offer('Marigold');offer('Lantern');
      reply.placeholder='Or invent a word…';note.textContent='Choose a suggestion or type a word of your own.';break;
    case 'story':
      offer('You’re in a loop','You are stuck in a loop.');
      offer('I told you to','I told you to write it.');
      note.textContent='Explain the handwriting to Mira.';break;
    case 'count':
      showLine(state.line.slice(0,-countdown.length));
      reply.placeholder='Type “'+state.word+'” during the count…';
      effect(soundName,startCount);return;
    case 'choice':
      key('1 · Board the train','1',true);key('2 · Stay at the desk','2');
      note.textContent='The bell has fallen silent. Your choice changes the ending.';break;
    case 'ending':
      key('9 · Remember me','9',true);btn('Hang up',ready);
      note.textContent='Rehearsal memory lasts in this tab until refresh or 24 hours.';break;
    case 'return':
      offer('Go see the sea');offer('Take a day off');
      note.textContent='A final reply clears the word.';break;
    case 'done':
      btn(saved?'Hang up & call back':'Play again',answer,true);btn('Hang up',ready);
      note.textContent=saved?'Your next call opens with the ending you chose.':'The line goes quiet.';break;
  }
  effect(soundName,()=>voice(state.line));
}
form.onsubmit=ev=>{ev.preventDefault();const speech=reply.value.trim();if(speech) sendTurn({speech});};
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
