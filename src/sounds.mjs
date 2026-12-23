// Short, original telephone-band effects. The server and the browser use the same PCM.
// A small set of motifs, never a word or caller identifier in the URL.
// Each plays on struck glass at midnight and soft strings at daybreak.
const scale=[392,440,523.25,587.33,659.26,783.99,880,1046.5];
export function motif(word) {
  let n=0;
  for(const ch of word) n=(n*31+ch.charCodeAt(0))%997;
  return n%24;
}
export function tuneNotes(n) {
  const first=n%4;
  const second=first+1+(Math.floor(n/4)%3);
  return [first,second,n<12?second+1:first+1, n<12 ? 5 : 2];
}
export function tuneName(scene) {
  return (scene.morning?'dawn':'ink')+'-'+motif(scene.word);
}
export const cues=['bell','release','train','ring','clock','crossing',
  ...Array.from({length:24},(_,i)=>'ink-'+i),...Array.from({length:24},(_,i)=>'dawn-'+i)];
export function sound(name) {
  const score=/^(ink|dawn)-(\d{1,2})$/.exec(name);
  const notes=score && +score[2]<24 && tuneNotes(+score[2]).map(i=>scale[i]);
  const dawn=score?.[1]==='dawn';
  const rate=8000, length=notes?1.28:{crossing:.91,bell:1.35,release:1.05,train:1.55,ring:1.35,clock:1.84}[name];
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
  // Soft mechanical transients. Seed the noise to keep each rendering reproducible.
  let seed=131;
  const noise=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2147483648-1};
  const tap=(x,f)=>x<0?0:Math.min(1,x*1000)*Math.exp(-52*x)*(tone(f,x)+.49*noise()+.3*tone(f*1.71,x));
  const string=(f,t)=>t<0?0:Math.min(1,t*42)*Math.exp(-4.4*t)*
    (.78*tone(f,t)+.35*tone(f+2.2,t)+.27*tone(f/2,t)+.18*tone(f*2,t));
  for(let i=0;i<(bytes.length-44)/2;i++){
    const t=i/rate;
    let a=0;
    if(notes) {
      for(let j=0;j<4;j++){
        const x=t-[0,.185,.39,.68][j], f=notes[j];
        a+=(dawn ? string(f,x) : chime(f,x))*(j===3?.91:.78);
      }
      if(dawn) a+=.28*string(392,t-.69);
    }
    if(name==='crossing') {
      // Switchboard latch, a burst of line noise, then the first bell backwards.
      a=.64*tap(t-.02,710)+.5*tap(t-.11,1150)+.55*tap(t-.78,825);
      a+=.58*chime(622,.5-t)+.75*chime(830,.79-t)+.045*noise()*Math.sin(Math.PI*t/length);
    }
    if(name==='clock'){
      const beat=Math.floor(t/.58), x=t%.58;
      const pitch=beat%2===0?940:710;
      a=.34*(tone(pitch,x)+.5*tone(pitch*1.7,x)+.26*tone(2420,x))*Math.exp(-78*x)*Math.min(1,x*1500);
    }
    if(name==='bell') a=chime(830,t)+chime(622,t-.34);
    if(name==='release') a=chime(622,t)+chime(830,t-.23)+chime(1244,t-.48)*.55;
    if(name==='ring'){
      const x=t%.71;
      a=(tone(440,t)+tone(480,t))*.49*Math.max(0,Math.min(1,x*120,(.43-x)*90));
      a+=.38*tap(x-.02,1200)+.22*tap(x-.44,920);
    }
    if(name==='train') a=(tone(388-9*t,t)+.6*tone(490-10*t,t)+.5*tone(582-14*t,t))*.6*Math.sin(Math.PI*t/length);
    if(name==='train'){
      const wheel=t%.38;
      a=.78*a+.36*tap(wheel,630)+.26*tap(wheel-.095,480)+.04*noise()*Math.sin(Math.PI*t/length);
    }
    const gain=Math.min(1,t*80,(length-t)*16)*.36;
    view.setInt16(44+i*2,Math.max(-1,Math.min(1,a*gain))*32767,true);
  }
  return bytes;
}
