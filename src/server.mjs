import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import twilio from 'twilio';
import {WebSocketServer, WebSocket} from 'ws';
import {actor} from './actor.mjs';
import {callerKey,openMemory} from './memory.mjs';
import {connectCall} from './relay.mjs';
import {redisConfig,remoteMemory} from './remote-memory.mjs';
import {sound,cues} from './sounds.mjs';
import {createBoards} from './board.mjs';
import {bundle} from '../scripts/build.mjs';

function equals(a,b) {
  const left=Buffer.from(a),right=Buffer.from(b);
  return left.length===right.length && timingSafeEqual(left,right);
}
export function settings(env=process.env) {
  const origin=(env.PUBLIC_ORIGIN || env.RENDER_EXTERNAL_URL || '').trim().replace(/\/$/,'');
  if(origin && (!/^https:\/\/[a-z0-9.-]+(?::\d{1,5})?$/.test(origin) || new URL(origin).origin!==origin))
    throw Error('PUBLIC_ORIGIN must be a lowercase public HTTPS origin without a path.');
  const ready=Boolean(origin && /^AC[0-9a-f]{32}$/i.test(env.TWILIO_ACCOUNT_SID || '') &&
      env.TWILIO_AUTH_TOKEN && env.GEMINI_API_KEY && env.MEMORY_SECRET?.length>=32);
  if(env.NODE_ENV==='production' && !ready) throw Error('Missing live settings. See .env.example.');
  const redis=redisConfig(env);
  if(env.RENDER==='true' && !redis && ready) throw Error('redis_settings');
  return {origin,ready,redis,account:env.TWILIO_ACCOUNT_SID,token:env.TWILIO_AUTH_TOKEN,
    secret:env.MEMORY_SECRET,monitor:env.MONITOR_KEY,db:env.MEMORY_DB||'data/tickets.db',
    model:env.GEMINI_MODEL || 'gemini-3.5-flash-lite',apiKey:env.GEMINI_API_KEY};
}
function twiml(origin,ticket){
  const response=new twilio.twiml.VoiceResponse();
  const relay=response.connect().conversationRelay({
    url:origin.replace(/^https:/,'wss:')+'/relay', language:'en-US',
    ttsProvider:'Amazon',voice:'Joanna-Neural',transcriptionProvider:'Deepgram',speechModel:'nova-3-general',
    dtmfDetection:true,interruptible:'any',reportInputDuringAgentSpeech:'any',preemptible:false,
    partialPrompts:true,partialPromptOnHangup:false, hints:'Mira,lantern,paper boat,train,desk',profanityFilter:true
  });
  relay.parameter({name:'ticket',value:ticket});
  response.hangup();
  return response.toString();
}
const stamp=()=>randomBytes(18).toString('base64url');
export function createApp(cfg=settings(),options={}){
  const page=bundle(Boolean(cfg.ready && cfg.monitor?.length>=24),cfg.ready);
  const boards=createBoards();
  const effects=new Map(cues.map(n=>['/sounds/'+n+'.wav',n]));
  const active=new Set(),tickets=new Map(),recent=[], relay=new WebSocketServer({noServer:true,maxPayload:32768,perMessageDeflate:false});
  let memory;
  if(cfg.ready) {
    if(cfg.redis) memory=remoteMemory(cfg.redis,options.redisClient);
    else {
      if(cfg.db!==':memory:') mkdirSync(dirname(cfg.db),{recursive:true,mode:0o700});
      memory=openMemory(cfg.db);
    }
  }
  const improv=options.act || (cfg.ready ? actor(cfg) : undefined);
  const validate=(sig,url,params={})=> {
    if(!cfg.ready || !sig) return false;
    try{return twilio.validateRequest(cfg.token,sig,url,params);} catch {return false;}
  };
  function report(id,ev) {
    boards.record(id,ev);
    recent.push({at:Date.now(),id,...ev});
    if (recent.length>72) recent.shift();
  }
  const server=createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src blob: 'self'; img-src data: 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    const reply=(status,data,type='text/plain')=>{res.writeHead(status,{'Content-Type':type});res.end(data);};
    try {
      if(req.url==='/health' && (req.method==='GET'||req.method==='HEAD'))
        return reply(200,JSON.stringify({mode:cfg.ready?'configured':'rehearsal'}),'application/json');
      if(cfg.ready && req.url==='/board'){
        const token=/^Bearer ([a-zA-Z0-9_-]{32})$/.exec(req.headers.authorization||'')?.[1];
        if(req.method==='GET'){
          const board=boards.read(token);
          return board?reply(200,JSON.stringify(board),'application/json'):reply(401,'Board expired');
        }
        if(req.headers.origin!==cfg.origin || req.headers['x-night-board']!=='1')return reply(403,'Forbidden');
        if(req.method==='DELETE'){boards.close(token);return reply(204,'');}
        if(req.method!=='POST')return reply(405,'Method not allowed');
        const board=boards.create();
        return board?reply(201,JSON.stringify(board),'application/json'):reply(429,'Boards busy');
      }
      if(req.method==='GET'){
        if(req.url==='/') return reply(200,page,'text/html; charset=utf-8');
        if(effects.has(req.url)){
          const cue=effects.get(req.url);
          if(typeof cue==='string')effects.set(req.url,sound(cue));
          return reply(200,effects.get(req.url),'audio/wav');
        }
        if(req.url==='/events'){
          if(!cfg.monitor || cfg.monitor.length<24 || !equals(req.headers.authorization||'','Bearer '+cfg.monitor)) return reply(401,'Unauthorized');
          return reply(200,JSON.stringify(recent.filter(e=>Date.now()-e.at<300000)),'application/json');
        }
      }
      if(req.url!=='/voice' || req.method!=='POST') return reply(404,'Not found');
      if(!cfg.ready) return reply(503,'Phone setup incomplete');
      if(!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded')) return reply(415,'Expected form');
      let body='',size=0;
      req.setEncoding('utf8');
      for await (const chunk of req) {
        size+=Buffer.byteLength(chunk);
        if(size>32768) return reply(413,'Too large');
        body+=chunk;
      }
      const fields=Object.create(null);
      for (const [k,v] of new URLSearchParams(body)) {
        if(k in fields) return reply(400,'Duplicate field');
        fields[k]=v;
      }
      if(!validate(req.headers['x-twilio-signature'],cfg.origin+'/voice',fields) ||
          fields.AccountSid!==cfg.account || !/^CA[0-9a-f]{32}$/i.test(fields.CallSid)) return reply(403,'Forbidden');
      if(active.size>=8 || tickets.size>=128) return reply(200,'<Response><Say>All lines are busy. Please try again shortly.</Say><Hangup/></Response>','text/xml');
      const ticket=stamp();
      tickets.set(ticket,{sid:fields.CallSid,expires:Date.now()+60000,key:callerKey(cfg.secret,fields.From)});
      return reply(200,twiml(cfg.origin,ticket),'text/xml');
    } catch {return reply(400,'Bad request');}
  });
  server.requestTimeout=15000;
  const sweep=setInterval(()=>{boards.sweep();for(const [id,row] of tickets) if(row.expires<Date.now()) tickets.delete(id);},15000);
  sweep.unref();
  server.on('upgrade',(req,socket,head)=>{
    const sig=req.headers['x-twilio-signature'];
    const canonical=cfg.origin+'/relay';
    const urls=[canonical,canonical.replace(/^https:/,'wss:')];
    if(req.url!=='/relay' || relay.clients.size>=16 || !urls.some(url=>validate(sig,url) || validate(sig,url+'/'))){
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;
    }
    relay.handleUpgrade(req,socket,head,ws=>{
      let call, sid;
      const timeout=setTimeout(()=>ws.terminate(),8000);
      const id=stamp().slice(0,16);
      const send=m=>{
        if(ws.readyState===WebSocket.OPEN) ws.send(JSON.stringify(m));
        if(m.type==='end') setTimeout(()=>ws.close(),2500).unref();
      };
      ws.on('error',()=>ws.terminate());
      ws.on('close',()=>{clearTimeout(timeout);call?.close();if(sid)active.delete(sid);});
      ws.on('message',async(data,isBinary)=>{
        try {
          if(isBinary) return ws.close(1003);
          const m=JSON.parse(data);
          if(call) return await call.receive(m);
          const ticket=m.customParameters?.ticket, row=tickets.get(ticket);
          if(m.type!=='setup' || !row || row.expires<Date.now() || row.sid!==m.callSid ||
            m.accountSid!==cfg.account || active.has(m.callSid) || active.size>=8) return ws.close(1008,'Invalid session');
          tickets.delete(ticket);active.add(sid=m.callSid);clearTimeout(timeout);
          call=connectCall({send,origin:cfg.origin,act:improv,memory,key:row.key,pair:code=>boards.connect(code,id),report:ev=>report(id,ev)});
          await call.start();
        } catch {ws.close(1008,'Invalid message');}
      });
    });
  });
  server.on('close',()=>{clearInterval(sweep);memory?.close();});
  return {server,checkMemory:()=>memory?.ping?.(),stop(){ for(const ws of relay.clients) ws.terminate(); relay.close();server.close(); }};
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const cfg=settings();
  const {server,stop}=createApp(cfg);
  const port=Number(process.env.PORT||3000);
  server.listen(port,process.env.HOST||'127.0.0.1',()=>console.log('Night desk on port '+port+' • '+(cfg.ready?'phone configured':'rehearsal only')));
  process.once('SIGTERM',stop);process.once('SIGINT',stop);
}
