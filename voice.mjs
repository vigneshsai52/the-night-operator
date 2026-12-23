// The Night Operator · private browser rehearsal. Run with Node 24.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {WebSocketServer, WebSocket} from 'ws';
import {connectCall} from './src/relay.mjs';
import {validWord} from './src/story.mjs';
import {sound,cues} from './src/sounds.mjs';
export {loadActor} from './src/actor.mjs';

const host = '127.0.0.1';
const file = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const marks = ['five','four','three','two'];
const day = 86400000;

export function readTicket(t, now=Date.now()) {
  if (!t || !validWord(t.word) || !['desk','train'].includes(t.route) ||
      !Number.isSafeInteger(t.expires) || t.expires<=now || t.expires>now+day) return null;
  return {word:t.word,route:t.route,expires:t.expires};
}

// Only the on-screen mark can become playback evidence. The caller's transcript
// never supplies the number. The phone backend parses the same interrupted text.
export function fromBrowser(input) {
  if (input.type==='cut' && marks.includes(input.mark))
    return {type:'interrupt',utteranceUntilInterrupt:marks.slice(0,marks.indexOf(input.mark)+1).join('. ')+'.'};
  if (input.type==='key' && typeof input.digit==='string' && /^[01239*#]$/.test(input.digit))
    return {type:'dtmf',digit:input.digit};
  if (input.type==='answer' && typeof input.speech==='string' && input.speech.trim())
    return {type:'prompt',voicePrompt:input.speech.trim().slice(0,240),last:true};
  return null;
}

export function createStudio({act, idleMs=45000, maxMs=480000}={}) {
  const html=file('voice/index.html').replace('<!--STATION-->',file('web/station.svg'));
  const assets=new Map([
    ['/', ['text/html; charset=utf-8',html]],
    ['/voice.css',['text/css; charset=utf-8',file('web/style.css')+'\n'+file('voice/voice.css')]],
    ['/voice.js',['text/javascript; charset=utf-8',file('voice/voice.js')]]
  ]);
  for(const name of cues)
    assets.set('/sounds/'+name+'.wav',['audio/wav',sound(name)]);
  const wss=new WebSocketServer({noServer:true,maxPayload:2048,perMessageDeflate:false});
  const address=()=>host+':'+server.address().port;
  function local(req){
    return req.socket.remoteAddress===host && req.headers.host===address() &&
      !('x-forwarded-for' in req.headers || 'x-forwarded-host' in req.headers || 'forwarded' in req.headers);
  }
  const server=createServer((req,res)=>{
    const end=(status,text,type='text/plain')=>{res.writeHead(status,{'Content-Type':type});res.end(text)};
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Permissions-Policy','camera=(), microphone=(self), geolocation=()');
    res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self' ws://"+address()+"; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
    if(!local(req)) return end(403,'Local preview only.');
    if(req.url==='/favicon.ico')return end(204,'');
    if(req.method!=='GET'||!assets.has(req.url))return end(404,'Unknown page');
    const [type,body]=assets.get(req.url);
    end(200,body,type);
  });
  server.requestTimeout=8000;
  server.on('upgrade',(req,socket,head)=>{
    if(!local(req)||req.url!=='/line'||req.headers.origin!=='http://'+address()||wss.clients.size>=3)
      return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws));
  });
  // Bounded even across repeated restarts of a scene.
  let uses=[];
  const limited=async (...args)=>{
    const now=Date.now();
    uses=uses.filter(at=>now-at<60000);
    if(uses.length>=12) throw Error('local_limit');
    if(!act) throw Error('unavailable');
    uses.push(now);
    return act(...args);
  };
  wss.on('connection',ws=>{
    let call, callBridged=false, saved, ticketChange, stage, word='', line='', cue='', activity=0;
    const timer=setTimeout(()=>ws.terminate(),7000);
    ws.on('close',()=>{clearTimeout(timer);call?.close()});
    ws.on('error',()=>ws.terminate());
    const emit=packet=>{if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(packet))};
    const memory={
      get(){return readTicket(saved)},
      save(_,s){saved=ticketChange={word:s.word,route:s.route,expires:Date.now()+day}},
      erase(){saved=ticketChange=null}
    };
    function send(m){
      if(m.type==='hints'){
        const [hint]=m.hints.split(',');
        word=validWord(hint)?hint:'';
      }
      if(m.type==='play' && m.preemptible)return emit({type:'waiting',cue:m.source});
      if(m.type==='play')cue=m.source;
      if(m.type==='text')line=m.token.replace(/<break[^>]*>/g,'').replace(/\s+/g,' ').trim();
      if(m.type==='end'){emit({type:'end'});ws.close(1000)}
    }
    function report(event) {
      if(!line || event.event==='interrupt' || event.event==='disconnected')return;
      stage=event.stage;
      if(stage==='echo') callBridged=true;
      if(stage==='word') callBridged=false;
      emit({type:'scene',stage,word,line,cue,route:event.route,misses:event.misses,
        bridged:Boolean(callBridged),source:event.source,serverMs:event.serverMs,reason:event.reason,model:event.model,ticketChange});
      cue='';line='';ticketChange=undefined;
    }
    ws.on('message',async(data,binary)=>{
      try{
        if(binary || ++activity>85) return ws.close(1008);
        const input=JSON.parse(data);
        if(!call){
          if(input.type!=='begin')return ws.close(1008);
          clearTimeout(timer);
          saved=readTicket(input.ticket);
          call=connectCall({send,report,origin:'',memory,key:'local',act:limited,idleMs,maxMs});
          call.start();
          return;
        }
        const msg=fromBrowser(input);
        if(!msg || (msg.type==='interrupt' && stage!=='count'))return ws.close(1008);
        await call.receive(msg);
      }catch{ws.close(1008)}
    });
  });
  return {server,listen(port=3211,cb){server.listen(port,host,cb)},stop(){
    for(const ws of wss.clients)ws.terminate();
    wss.close();server.close();server.closeAllConnections();
  }};
}

