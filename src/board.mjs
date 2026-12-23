import {randomBytes,randomInt} from 'node:crypto';

// The browser can only read its own board. The numeric code is write-only:
// a caller can pair their current call, never retrieve somebody else's events.
export function createBoards(now=Date.now) {
  const viewers=new Map(),codes=new Map(),calls=new Map();
  const remove=board=>{
    viewers.delete(board.token);
    if(codes.get(board.code)===board)codes.delete(board.code);
    if(board.id)calls.delete(board.id);
  };
  function sweep() {
    for(const b of viewers.values())if(now()>=b.until)remove(b);
  }
  function create(){
    sweep();
    if(viewers.size>=64)return null;
    const token=randomBytes(24).toString('base64url');
    let code;
    do {code=String(randomInt(100000,1000000));} while(codes.has(code));
    const until=now()+120000;
    const board={token,code,until,events:[]};
    viewers.set(token,board);
    codes.set(code,board);
    return {code,token,until};
  }
  function connect(code,id){
    sweep();
    const board=codes.get(code);
    if(!board || calls.has(id))return false;
    codes.delete(code);
    board.id=id;
    calls.set(id,board);
    board.until=now()+300000;
    return true;
  }
  function record(id,event){
    const board=calls.get(id);
    if(!board || now()>=board.until)return;
    // Explicit allowlist. No caller ID, call SID, word, keypress, audio or transcript.
    const {event:kind,stage,route,misses,source,serverMs,stoppedAt,inWindow,mark}=event;
    board.events.push({event:kind,stage,route,misses,source,serverMs,stoppedAt,inWindow,mark});
    if(board.events.length>40)board.events.shift();
    if(kind==='disconnected'){
      board.until=now()+60000;
      calls.delete(id);
    }
  }
  function read(token){
    sweep();
    const b=viewers.get(token);
    return b?{paired:!!b.id,events:b.events}:null;
  }
  function close(token){
    const b=viewers.get(token);
    if(b)remove(b);
  }
  return {create,connect,record,read,close,sweep};
}
