// Short, original telephone-band effects. The server and the browser use the same PCM.
export function sound(name) {
  const rate=8000, length={bell:1.35,release:1.05,train:1.55,ring:1.35,clock:1.84}[name];
  if (!length) throw Error('unknown_effect');
  const bytes=new Uint8Array(44+Math.round(rate*length)*2);
  const view=new DataView(bytes.buffer);
  const literal=(at,s)=>[...s].forEach((c,i)=>bytes[at+i]=c.charCodeAt(0));
  const u32=(at,n)=>view.setUint32(at,n,true), u16=(at,n)=>view.setUint16(at,n,true);
  literal(0,'RIFF');u32(4,bytes.length-8);literal(8,'WAVEfmt ');u32(16,16);
  u16(20,1);u16(22,1);u32(24,rate);u32(28,rate*2);u16(32,2);u16(34,16);
  literal(36,'data');u32(40,bytes.length-44);
  const tone=(f,t)=>Math.sin(2*Math.PI*f*t);
  const chime=(f,t)=>t<0 ? 0 : (tone(f,t)+0.39*tone(2.014*f,t)+0.14*tone(3.06*f,t))*Math.min(t*160,1)*Math.exp(-4.3*t);
  for(let i=0;i<(bytes.length-44)/2;i++){
    const t=i/rate;
    let a=0;
    if(name==='clock'){
      const beat=Math.floor(t/.58), x=t%.58;
      const pitch=beat%2===0?940:710;
      a=.34*(tone(pitch,x)+.5*tone(pitch*1.7,x)+.26*tone(2420,x))*Math.exp(-78*x)*Math.min(1,x*1500);
    }
    if(name==='bell') a=chime(830,t)+chime(622,t-.34);
    if(name==='release') a=chime(622,t)+chime(830,t-.23)+chime(1244,t-.48)*.55;
    if(name==='ring') a=(tone(440,t)+tone(480,t))*.6*(t%.73<.42?1:0);
    if(name==='train') a=(tone(388-9*t,t)+.6*tone(490-10*t,t)+.5*tone(582-14*t,t))*.6*Math.sin(Math.PI*t/length);
    const gain=Math.min(1,t*80,(length-t)*16)*.36;
    view.setInt16(44+i*2,Math.max(-1,Math.min(1,a*gain))*32767,true);
  }
  return bytes;
}
