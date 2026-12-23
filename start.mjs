// Run from the directory with your .env. No secrets are written or printed.
import {existsSync,readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {loadActor,reason,DEADLINE,MODELS,actor} from './src/actor.mjs';
import {begin,play} from './src/story.mjs';

function serve(app,port,host,display){
  app.server.once('error',e=>{
    console.error(e.code==='EADDRINUSE'?'Port '+port+' is already in use. Stop the earlier server with Ctrl+C.':'Server startup failed. Check host and port.');
    app.stop();process.exitCode=1;
  });
  app.server.listen(port,host,()=>console.log(display));
  process.once('SIGTERM',app.stop);process.once('SIGINT',app.stop);
}
async function probe(act){
  const sample=play(begin(),{speech:'marigold'}).next;
  const t=performance.now();
  try{
    const response=await act(sample,'My sister tucked a flower into the old timetable.',new AbortController().signal);
    console.log(response.model+' replied in '+Math.round(performance.now()-t)+' ms. Within the '+DEADLINE+' ms server budget.');
    return 'ok';
  }catch(e){
    const code=reason(e);
    console.log((e.model||'Gemini')+' · '+code+' after '+Math.round(performance.now()-t)+' ms. A caller would hear a local response.');
    return code;
  }
}
async function main(){
  const mode=process.argv[2] || 'voice';
  if(!['check','voice','phone','compare'].includes(mode)){
    console.error('Use voice, phone, check or compare.');process.exitCode=1;return;
  }
  const env={...(existsSync('.env')?parseEnv(readFileSync('.env','utf8')):{}),...process.env};
  // Explicit deployment preview. No credentials are required or used, and /voice
  // stays closed. Adding the phone credentials activates normal strict checks.
  if(mode==='phone' && env.ALLOW_RENDER_PREVIEW==='true' && env.RENDER==='true' &&
     ![env.TWILIO_AUTH_TOKEN,env.TWILIO_ACCOUNT_SID,env.GEMINI_API_KEY].some(Boolean)) {
    const {createApp,settings}=await import('./src/server.mjs');
    const port=Number(env.PORT||10000);
    serve(createApp(settings({})),port,'0.0.0.0','Browser rehearsal on port '+port+'. Phone calls disabled until configured.');
    return;
  }
  const act=loadActor(env);
  if(mode==='check'){
    if(await probe(act)!=='ok')process.exitCode=1;
    return;
  }
  if(mode==='compare'){
    let ok=0;
    for(const model of MODELS){
      const code=await probe(actor({apiKey:env.GEMINI_API_KEY,model}));
      if(code==='ok')ok++;
      if(!['ok','timeout','http_503','http_404'].includes(code))break;
    }
    if(!ok)process.exitCode=1;
    console.log('One sample per attempted model. Voice mode handles timeouts automatically.');
    return;
  }
  if(mode==='phone'){
    const {createApp,settings}=await import('./src/server.mjs');
    const cfg=settings(env);
    if(!cfg.ready)throw Error('phone_settings');
    const port=Number(env.PORT||3000);
    const host=env.RENDER==='true' ? '0.0.0.0' : (env.HOST||'127.0.0.1');
    const app=createApp(cfg,{act});
    // One non-blocking, read-only connectivity check. Never pass secrets or error bodies to logs.
    if(cfg.redis)app.checkMemory().then(ok=>console.log(ok?'Upstash PING acknowledged.':'Upstash PING unexpected.'),
      ()=>console.warn('Upstash PING unavailable. Check connectivity before testing return calls.'));
    serve(app,port,host,'Twilio webhook on port '+port+'. Memory backend: '+(cfg.redis?'Upstash':'SQLite')+'. Verify the phone connection with a live call.');
    return;
  }
  const {createStudio}=await import('./voice.mjs');
  serve(createStudio({act}),3211,'127.0.0.1','Mira v3 ready. Open http://127.0.0.1:3211 in Chrome. Local rehearsal only. Ctrl+C stops it.');
}
main().catch(e=>{
  if(e.message==='wrong_key')console.error('Check GEMINI_API_KEY in the .env in your current project directory. Never paste the key into chat.');
  else if(e.message==='redis_settings')console.error('Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN together. Use the HTTPS REST endpoint and write token.');
  else if(e.message==='bad_model')console.error('Set GEMINI_MODEL to one of '+MODELS.join(', ')+', or remove that optional setting.');
  else if(e.code==='ERR_MODULE_NOT_FOUND')console.error('Check your extraction. For a standalone install, open the mira-v2 folder and run npm ci.');
  else console.error('Check the project folder and the required .env settings in README.md.');
  process.exitCode=1;
});
