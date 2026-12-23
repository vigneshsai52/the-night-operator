import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {callerKey} from '../src/memory.mjs';
import {remoteMemory,redisConfig} from '../src/remote-memory.mjs';
import {createApp,settings} from '../src/server.mjs';
import {connectCall} from '../src/relay.mjs';

const env={RENDER:'true',RENDER_EXTERNAL_URL:'https://night-test.onrender.com',
  GEMINI_API_KEY:'local-test-only',TWILIO_ACCOUNT_SID:'AC'+'b'.repeat(32),
  TWILIO_AUTH_TOKEN:'test-only',MEMORY_SECRET:'x'.repeat(40),
  UPSTASH_REDIS_REST_URL:'https://fixture.upstash.io/',UPSTASH_REDIS_REST_TOKEN:'fake-test-only'};
const config=redisConfig(env),key=callerKey(env.MEMORY_SECRET,'+12025550131');
const press=digit=>({type:'dtmf',digit});
function service(request){return remoteMemory(config,{request});}
function call(t,memory,caller=key) {
  const lines=[];
  const relay=connectCall({memory,key:caller,origin:env.RENDER_EXTERNAL_URL,
    send:m=>{if(m.type==='text')lines.push(m.token);}});
  t.after(()=>relay.close());
  return {...relay,lines};
}
function database() {
  let saved=null;
  const log=[];
  async function request(url,o) {
    assert.equal(url,config.url);assert.equal(o.method,'POST');
    assert.equal(o.headers.authorization,'Bearer '+config.token);assert.equal(o.redirect,'error');
    const args=JSON.parse(o.body);
    log.push(args);
    assert.equal(args[1],'night:ticket:v1:'+key);
    let result;
    if(args[0]==='GET') result=saved;
    else if(args[0]==='SET'){
      assert.deepEqual(args.slice(3),['EX',86400]);saved=args[2];result='OK';
    } else if(args[0]==='DEL'){result=Number(saved!==null);saved=null;}
    else throw Error('unexpected command');
    return Response.json({result});
  }
  return {log,request};
}

test('Render domain is detected, explicit origin wins, partial Redis credentials fail closed',()=>{
  assert.equal(settings(env).origin,env.RENDER_EXTERNAL_URL);
  assert.equal(settings({...env,PUBLIC_ORIGIN:'https://night.example/'}).origin,'https://night.example');
  assert.throws(()=>settings({...env,UPSTASH_REDIS_REST_TOKEN:''}),/redis_settings/);
  assert.throws(()=>settings({...env,UPSTASH_REDIS_REST_URL:'https://fixture.upstash.io.bad.test'}));
  assert.throws(()=>settings({...env,UPSTASH_REDIS_REST_URL:'',UPSTASH_REDIS_REST_TOKEN:''}));
});

test('GET and HEAD health checks use no external commands and disclose no credentials',async t=>{
  const db=database();
  const app=createApp(settings(env),{redisClient:db,act:async()=>{throw Error('unexpected model call');}});
  t.after(()=>app.stop());
  app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
  const url='http://127.0.0.1:'+app.server.address().port+'/health';
  const head=await fetch(url,{method:'HEAD'});
  assert.equal(head.status,200);assert.equal(await head.text(),'');
  assert.deepEqual(await (await fetch(url)).json(),{mode:'configured'});
  assert.deepEqual(db.log,[]);
});

test('a fresh service can read an opt-in, then the morning consumes it',async t=>{
  const db=database();
  const first=call(t,service(db.request));await first.start();
  for(const digit of '0001')await first.receive(press(digit));
  assert.equal(db.log.length,1);
  await first.receive(press('9'));first.close();
  assert.match(first.lines.at(-1),/one day/);
  assert.deepEqual(JSON.parse(db.log[1][2]),{word:'lantern',route:'train'});
  assert.doesNotMatch(JSON.stringify(db.log),/1202555|test-only/);
  const next=call(t,service(db.request));await next.start();
  assert.match(next.lines[0],/carriage.*lantern/);
  await next.receive(press('0'));next.close();
  assert.equal(await service(db.request).get(key),null);
  assert.deepEqual(db.log.map(c=>c[0]),['GET','SET','GET','DEL','GET']);
});

test('a fast revocation is ordered after an unfinished save and cancels stale speech',async t=>{
  const db=database(),barrier=Promise.withResolvers();
  const c=call(t,service(async(url,o)=>{
    if(JSON.parse(o.body)[0]==='SET')await barrier.promise;
    return db.request(url,o);
  }));
  await c.start();
  for(const digit of '0002') await c.receive(press(digit));
  const save=c.receive(press('9')),erase=c.receive(press('*'));
  barrier.resolve(); await Promise.all([save,erase]);
  assert.deepEqual(db.log.map(c=>c[0]),['GET','SET','DEL']);
  assert.match(c.lines.at(-1),/night operator/);
  assert.ok(!c.lines.some(s=>s.includes("I'll keep")));
});

test('read failure or withheld caller ID keeps the play available without a save offer',async t=>{
  let calls=0;
  const offline=service(async()=>{calls++;return Response.json({error:'unavailable'},{status:503});});
  for(const id of [key,'']){
    const c=call(t,offline,id);await c.start();
    for(const digit of '0002')await c.receive(press(digit));
    assert.match(c.lines.at(-1),/I stayed/);assert.doesNotMatch(c.lines.at(-1),/Press nine/);
  }
  assert.equal(calls,1);
});

test('failed writes cannot announce success or disclose the backend error',async t=>{
  const c=call(t,service(async(_,o)=>JSON.parse(o.body)[0]==='GET'?
    Response.json({result:null}):Response.json({error:'private provider detail'})));
  await c.start();
  for(const digit of '00019')await c.receive(press(digit));
  assert.match(c.lines.at(-1),/can't confirm/);assert.doesNotMatch(c.lines.at(-1),/private|keep/);
});

test('end of call prevents a late remote read from speaking',async t=>{
  const barrier=Promise.withResolvers(),c=call(t,service(()=>barrier.promise));
  const started=c.start();c.close();barrier.resolve(Response.json({result:null}));
  await started;assert.deepEqual(c.lines,[]);
});

test('remote read has a deadline and rejects unexpected story data',async()=>{
  const hold=setTimeout(()=>{},500);
  try {
    const db=remoteMemory(config,{timeout:20,request:async(_,o)=>new Promise((resolve,reject)=>
      o.signal.addEventListener('abort',()=>reject(o.signal.reason),{once:true}))});
    await assert.rejects(db.get(key),{name:'TimeoutError'});
  } finally {clearTimeout(hold);}
  await assert.rejects(service(async()=>Response.json({result:'{"word":"<say>","route":"desk"}'})).get(key));
});

test('startup connectivity check issues only PING and never touches a caller record',async()=>{
  const log=[];
  const store=service(async(url,opt)=>{
    log.push(JSON.parse(opt.body));
    return Response.json({result:'PONG'});
  });
  assert.equal(await store.ping(),true);assert.deepEqual(log,[['PING']]);
});
