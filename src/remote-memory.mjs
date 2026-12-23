import {validWord} from './story.mjs';

const lifetime = 86400;
const ticket = row => validWord(row?.word) && ['desk','train'].includes(row.route);

export function redisConfig(env) {
  const url = env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/$/,'');
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if(!url && !token) return null;
  // Send the bearer token only to a database origin, never a user-controlled path or redirect.
  if(!/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.upstash\.io$/.test(url) || !token || /\s/.test(token))
    throw Error('redis_settings');
  return {url,token};
}

// REST keeps the process stateless across Render restarts. Only the keyed caller ID
// and the two validated story fields leave the app. Expiry is enforced by Redis.
export function remoteMemory({url,token},{request=fetch,timeout=1400}={}) {
  const writes = new Map();
  const name = key => {
    if(!/^[a-f0-9]{64}$/.test(key)) throw Error('invalid_caller');
    return 'night:ticket:v1:'+key;
  };
  async function command(args) {
    const res=await request(url,{
      method:'POST', redirect:'error', signal:AbortSignal.timeout(timeout),
      headers:{'content-type':'application/json',authorization:'Bearer '+token},
      body:JSON.stringify(args)
    });
    if(!res.ok) { await res.body?.cancel(); throw Error('memory_unavailable'); }
    const reply=await res.json();
    if(!reply || reply.error || !Object.hasOwn(reply,'result')) throw Error('memory_unavailable');
    return reply.result;
  }
  // Do not let a quick redial or star overtake a pending nine on this instance.
  function write(key, action) {
    const pending=(writes.get(key) || Promise.resolve()).catch(()=>{}).then(action);
    writes.set(key,pending);
    return pending.finally(()=>{if(writes.get(key)===pending) writes.delete(key);});
  }
  return {
    async ping(){return await command(['PING'])==='PONG';},
    async get(key) {
      if(!key) return null;
      if(writes.has(key)) await writes.get(key).catch(()=>{});
      const data=await command(['GET',name(key)]);
      if(data===null) return null;
      if(typeof data!=='string' || data.length>160) throw Error('invalid_ticket');
      const row=JSON.parse(data);
      if(!ticket(row)) throw Error('invalid_ticket');
      return {word:row.word,route:row.route};
    },
    save(key,s) {
      if(!ticket(s)) throw Error('invalid_ticket');
      const data=JSON.stringify({word:s.word,route:s.route});
      return write(key,async()=>{
        if(await command(['SET',name(key),data,'EX',lifetime])!=='OK') throw Error('save_failed');
      });
    },
    erase(key) {
      if(!key) return;
      return write(key,async()=>{
        if(![0,1].includes(await command(['DEL',name(key)]))) throw Error('erase_failed');
      });
    },
    close(){}
  };
}
