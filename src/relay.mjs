import {tuneName} from './sounds.mjs';
import {reason,MODELS} from './actor.mjs';
import {begin, clean, needsAI, play, reminder} from './story.mjs';

export function countMark(fragment) {
  const text=String(fragment||'').replace(/<[^>]*>/g,' ').toLowerCase();
  const heard=text.split(/press (?:zero|0)/).at(-1);
  if (/as i count down/.test(heard)) return '';
  // Only a countdown at the end of the *played* fragment can arm a cut.
  // An improvised sentence such as "I made two cups" provides no evidence.
  const suffix=heard.match(/(?:^|[.!?,:;]\s*|^\s*)((?:(?:five|four|three|two|one|[1-5])\b[\s.!?,…-]*)+)$/)?.[1];
  const marks=suffix?.match(/\b(five|four|three|two|one|[1-5])\b/g);
  if (marks && marks.length>1 && !['five','5'].includes(marks[0])) return '';
  const last=marks?.at(-1);
  if (!last || last==='one'||last==='1') return '';
  return ['','','two','three','four','five'][last] || last;
}
export const inCountdown=fragment=>Boolean(countMark(fragment));
export function spokenText(line) {
  // Only these server-authored pauses may enter the Polly markup.
  return line.replace(/[<>&]/g,' ').replace(/Five\. Four\. Three\. Two\. One\.$/,
    ['Five.','Four.','Three.','Two.','One.'].join(' <break time="700ms"/> '));
}
export function connectCall({send,origin,act,memory,key,pair,report=()=>{},now=Date.now,
  maxMs=240000, idleMs=14500, maxTurns=28, cueDelayMs=720}) {
  let state, job, cutAt=null, mark, timer, closed=false, turns=0, nudged=false, failures=0;
  let remember=Boolean(key && memory), loading=null, changing=false;
  let pairing=null,paired=false,pairAttempts=0;
  const hardStop = setTimeout(finish,maxMs);
  hardStop.unref?.();
  function cancel(){
    job?.abort();
    job=null;
    clearTimeout(timer);
  }
  function close(){
    if(closed) return;
    closed=true;cancel();clearTimeout(hardStop);
    report({event:'disconnected',stage:state?.stage});
  }
  function finish(){
    if(closed) return;
    send({type:'end'});
    close();
  }
  function schedule(ms,fn){
    clearTimeout(timer);
    timer=setTimeout(fn,ms);
    timer.unref?.();
  }
  function deliver(next,sound='',event='response',details={}){
    const previous=state;
    state=next;
    cutAt=null;
    if(state.word!==previous?.word && (state.word || previous?.word)){
      send({type:'hints',hints:[state.word,'Mira','train','desk'].filter(Boolean).join(',')});
    }
    if(sound==='release') sound=tuneName(state);
    if(sound) send({type:'play',source:origin+'/sounds/'+sound+'.wav',loop:1,interruptible:true,preemptible:false});
    send({type:'text',token:spokenText(state.line),last:true,interruptible:true,preemptible:false});
    report({event,stage:state.stage,route:state.route,misses:state.misses,
      ...(state.mark ? {stoppedAt:state.mark} : {}),...details});
    // Budget for TTS, pauses and any short effect before starting the silence grace period.
    const playback = Math.ceil(state.line.split(/\s+/).length*450)+(sound?1600:0)+(state.stage==='count'?3000:0);
    if(state.stage==='done') schedule(playback+1800,finish);
    else schedule(playback+(state.stage==='count'?Math.min(4200,idleMs):idleMs),onSilent);
  }
  function onSilent(){
    if(closed) return;
    if(nudged) return deliver({...state,stage:'done',line:"The line's gone quiet. I'll be here if you ring back."},'','timeout');
    nudged=true;
    deliver(reminder(state,remember),state.stage==='count'?'bell':'','nudge');
  }
  function start() {
    const welcome = saved => {
      if(!closed) deliver(begin(saved),saved?tuneName({morning:true,word:saved.word}):'',saved?'return call':'connected');
    };
    const offline = () => {
      remember=false;
      if(!closed) report({event:'memory unavailable'});
      welcome(null);
    };
    try {
      const saved=remember ? memory.get(key) : null;
      if(!saved?.then) return welcome(saved);
      loading=saved.then(welcome,offline).finally(()=>{loading=null;});
      return loading;
    } catch {offline();}
  }
  function pairDigit(digit){
    if(!pair || paired || !['word','return'].includes(state.stage))return false;
    if(pairing===null && (digit!=='7' || pairAttempts>=3))return false;
    cancel();
    if(pairing===null){
      pairing='';pairAttempts++;
      send({type:'text',token:'Enter the six digits on your board, or press pound to cancel.',last:true,interruptible:true});
    } else if(digit==='#'){
      pairing=null;
      deliver(state,'','resumed');
      return true;
    } else {
      pairing+=digit;
      if(pairing.length===6){
        paired=pair(pairing);
        pairing=null;
        const lead=paired?'Board connected. ':'That board is unavailable. ';
        deliver({...state,line:lead+state.line.replace(/^(?:Board connected|That board is unavailable)\. /,'')},'',paired?'paired':'resumed');
        return true;
      }
    }
    schedule(14000,()=>{pairing=null;deliver(state,'','resumed');});
    return true;
  }
  async function receive(m){
    if(loading) await loading;
    if(closed || !state || !m || typeof m!=='object') return;
    const revoke=(m.type==='dtmf' && m.digit==='*') ||
      (m.type==='prompt' && m.last===true && typeof m.voicePrompt==='string' &&
        /^(delete my memory|start over)$/.test(clean(m.voicePrompt)));
    // Finishing an opt-in waits for storage. Only a revocation can supersede it.
    if(changing && !revoke) return;
    if(m.type==='error'){
      report({event:'relay error',code:String(m.code||'').replace(/[^0-9]/g,'').slice(0,6)});
      if(++failures>=3) finish();
      return;
    }
    if(state.stage==='done' && !revoke) return;
    if(revoke)pairing=null;
    if(!revoke && m.type==='dtmf' && typeof m.digit==='string' && /^[0-9#]$/.test(m.digit) && pairDigit(m.digit))return;
    if(pairing!==null)return;
    if(m.type==='interrupt'){
      cancel();
      mark=state.stage==='count' ? countMark(m.utteranceUntilInterrupt) : '';
      cutAt=mark ? now() : null;
      report({event:'interrupt',stage:state.stage,inWindow:cutAt!==null,mark});
      schedule(idleMs,onSilent);
      return;
    }
    const e={};
    if(m.type==='prompt'){
      // New speech can cancel a pending improv. Only a final can score,
      // change the story, spend a model request or change persisted memory.
      if(m.last===false && job && typeof m.voicePrompt==='string' && m.voicePrompt.trim()){
        cancel();schedule(idleMs,onSilent);
      }
      if(m.last!==true || typeof m.voicePrompt!=='string' || !m.voicePrompt.trim()) return;
      e.speech=m.voicePrompt.trim().slice(0,300);
      e.cut=cutAt!==null && now()-cutAt<9000;
      if(e.cut) e.mark=mark;
    } else if(m.type==='dtmf' && typeof m.digit==='string' && /^[0-9*#]$/.test(m.digit)){
      e.digit=m.digit;
    } else return;
    const t=now();
    cancel();nudged=false;cutAt=null;
    if(++turns>maxTurns) return deliver({...state,stage:'done',line:"My shift is over. Ring back for another night."},'','turn limit');
    // Every newer final, DTMF digit, hangup or interruption revokes ownership of this response.
    const current=job=new AbortController();
    let ai={},source=e.digit?'keypad':'rules';
    const diagnostics={};
    if(act && needsAI(state,e)){
      // A preemptible station clock fills a long pause. It never delays a reply.
      const tick=setTimeout(()=>{
        if(!closed && job===current && !current.signal.aborted){
          send({type:'play',source:origin+'/sounds/clock.wav',loop:1,interruptible:true,preemptible:true});
        }
      },cueDelayMs);
      try {
        ai=await act(state,e.speech,current.signal);
        if(MODELS.includes(ai.model))diagnostics.model=ai.model;
        source='model';
      }catch(err){
        diagnostics.reason=reason(err);
        if(MODELS.includes(err?.model))diagnostics.model=err.model;
        source='fallback';
      }finally{clearTimeout(tick)}
    }
    if(closed || current.signal.aborted || job!==current) return;
    const r=play(state,e,ai,remember);
    if(r.effect && memory && key) {
      changing=true;
      try {
        if(r.effect==='save') await memory.save(key,r.next);
        if(r.effect==='erase') await memory.erase(key);
      } catch {
        if(closed || job!==current) return;
        job=null;
        return deliver({...state,stage:'done',line:"I can't confirm the change. Any entry expires within a day. Press star to try clearing it."},'','memory unavailable');
      } finally {
        if(job===current || !job) changing=false;
      }
      if(closed || job!==current) return;
    }
    job=null;
    deliver(r.next,r.sound,r.effect || 'response',{source,serverMs:now()-t,...diagnostics});
  }
  return {start,receive,close};
}
