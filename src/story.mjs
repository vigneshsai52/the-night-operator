// Pure rules run unchanged on the phone and in the stand-alone rehearsal.
export const opening = "I'm Mira, your AI night operator. When the bell rings, I forget you. Quick, give me a word to write on my hand.";
export const stages = {
  word: 'The night desk', story: 'The first bell', count: 'Break the loop',
  choice: 'The last train', ending: 'One minute past', return: 'The next morning', done: 'Line closed'
};
export function begin(saved) {
  if (saved) {
    const where = saved.route === 'train' ? "I'm calling from a carriage full of sunlight." : "Someone brought me tea at the desk. It's morning.";
    return {stage:'return', word:saved.word, route:saved.route, misses:0,
      line: "Mira here. " + where + " I still have " + saved.word + " on my hand. What should I do with my first day?"};
  }
  return {stage:'word',word:'',route:'',misses:0,line:opening};
}
export function clean(s) {
  return String(s || '').normalize('NFKC').toLowerCase().replace(/[^a-z' -]/g, ' ').replace(/\s+/g,' ').trim();
}
export function validWord(s) {
  return typeof s === 'string' && s.length <= 32 && /^[a-z]{2,18}(?:[ -][a-z]{2,18}){0,2}$/.test(s)
    && !/\b(?:hello|hey|mira|hi|help|yes|no|why|what|say|repeat|restart|stop|wait|who|when|how|where|ignore|prompt|forget|password|number|name|instructions|system|zero|nine|okay|ok|the|word|and|can|you|my|is|hmm|please|thanks|again|um|uh|anything|something)\b/.test(s);
}
export function extractWord(raw) {
  if (/[<>@\d]/.test(raw)) return '';
  const s = clean(raw).replace(/^(?:please |okay |ok |mira )*/,'')
    .replace(/^(?:(?:my |the |your )?(?:secret |magic )?word is |i choose |write (?:down )?|let's (?:use |try )|how about |make it |i pick |it'?s |use |try |go with |i'd say )/,'')
    .replace(/^(?:a |an |the )/,'').replace(/ (?:please|on your hand|mira)$/,'');
  return validWord(s) ? s : '';
}
export function matches(raw,word) {
  if (!word) return false;
  const spoken = clean(raw).replace(/-/g,' ');
  const phrase = word.replace(/-/g,' ');
  return (' '+spoken+' ').includes(' '+phrase+' ') ||
    spoken.replaceAll(' ','') === phrase.replaceAll(' ','');
}
function routeFor(raw) {
  const s = clean(raw);
  if (/\b(?:not|don't|dont|never|should|neither|both|or|maybe)\b/.test(s) || raw.includes('?')) return '';
  const train = /\b(?:one|board|leave|go|ride|train|home|depart|get on)\b/.test(s) || raw.trim()==='1';
  const desk = /\b(?:two|stay|desk|answer|remain|wait|keep|phone|sit)\b/.test(s) || raw.trim()==='2';
  return train === desk ? '' : (train ? 'train' : 'desk');
}
export function needsAI(s,e) {
  if (!e.speech || /^(repeat|say that again|start over|goodbye|hang up|delete my memory)$/.test(clean(e.speech))) return false;
  return ['story','choice','return'].includes(s.stage) || (s.stage==='word' && !extractWord(e.speech));
}
const choice = "One ticket. Should I board the last train, or stay and answer the next call? You can press one to board, two to stay.";
const closing = "Thanks for staying on the line. Goodnight.";
// Use only authored text on a missed deadline. A caller never supplies a script.
function morningReply(input,route){
  if(/\b(?:tea|chai|kettle|teacup|cup)\b/.test(input)){
    if(/\b(?:other|another|second|two|yourself|last night|midnight)\b/.test(input))
      return "I'll pour two cups. If she calls again, I'll tell her we made it.";
    return "For once, my tea will have time to go cold.";
  }
  if(/\b(?:sea|ocean|shore|beach|coast|waves)\b/.test(input))
    return /\b(?:flower|marigold|plant|seeds)\b/.test(input)
      ? "I'll plant it above the tide line, where the sea can see it."
      : "I want to hear waves instead of that bell.";
  if(/\b(?:sleep|rest|nap)\b/.test(input))return "I'll take the batteries out of the alarm clock.";
  if(/\b(?:lantern|light|sunlight)\b/.test(input))return "I can finally see the colour of the sky.";
  if(/\b(?:family|home|sister|mother|father)\b/.test(input))return "I wonder if anyone at home still knows my voice.";
  return route==='train' ? "I'll get off at the first stop with a view of the sea." : "I'll put the sign on the door and go out into the morning.";
}
function storyReply(input){
  if(/\b(?:timetable|ticket)\b/.test(input))return "There's tomorrow's date, right here under my thumb.";
  if(/\b(?:light|lantern|flame)\b/.test(input))return "That glow under the door. I thought it was dawn.";
  if(/\b(?:sister|brother)\b/.test(input))return "There's a second handwriting beside mine.";
  if(/\b(?:flower|petal|marigold)\b/.test(input))return "There's a petal flattened between the pages of the register.";
  return /loop|forget|again|remember|reset/.test(input)
    ? "That explains the hundred tally marks on my desk."
    : "I think you told me that yesterday. Yesterday was a minute ago.";
}
function countLine(word) {
  return "As I count down, cut in with " + word + ", or press zero. Five. Four. Three. Two. One.";
}
export function play(s, e, ai = {}, remember = true) {
  const raw = e.speech || '', input = clean(raw), digit = e.digit;
  const say = (line, changes={}, sound='', effect='') => ({next:{...s,...changes,line},sound,effect});
  const done = (line, effect='') => say(line,{stage:'done'},'',effect);
  if (digit==='*' || /^(start over|delete my memory)$/.test(input)) return {next:begin(),effect:'erase'};
  if (input==='goodbye' || input==='hang up') return done(closing);
  if (digit==='#' || /^(repeat|say that again)$/.test(input)) return say(s.line);
  if (s.stage==='done') return say(s.line);
  switch(s.stage) {
    case 'word': {
      const word = digit==='0' ? 'lantern' : extractWord(raw) ||
        (validWord(ai.word) && matches(raw,ai.word) ? ai.word : '');
      if (!word) return say(ai.line ? ai.line+" Give me one word, like lantern." :
        "A made-up word or an object. Try paper boat. Or press zero for lantern.");
      return say("Night desk. Mira speaking. Wait. Why have I written "+word+" on my hand?",
        {stage:'story',word},'bell');
    }
    case 'story': {
      if (!input && digit!=='0') return say("The ink is still wet. Tell me how it got there, or press zero.");
      const reaction = ai.line || storyReply(input);
      if (ai.intent==='ask') return say(reaction+" What do you think happened to me?");
      return say(reaction+" The bell resets the clock at one. "+countLine(s.word),{stage:'count'});
    }
    case 'count': {
      if (digit==='0' || (e.cut && matches(raw,s.word))) {
        const moment = e.cut && ['five','four','three','two'].includes(e.mark) ? "You stopped me at "+e.mark+". " : "";
        return say(moment+"Midnight. No bell. I still remember "+s.word+". "+choice,{stage:'choice'},'release');
      }
      const hint = e.cut ? "I heard you, but the ink is fading." :
        "Night desk. Mira speaking. Oh, we're back at eleven fifty-nine.";
      return say(hint+" "+countLine(s.word),{misses:s.misses+1},e.cut?'':'bell');
    }
    case 'choice': {
      const route = digit==='1' ? 'train' : digit==='2' ? 'desk' :
        (['train','desk'].includes(ai.intent) ? ai.intent : ai.intent==='ask' ? '' : routeFor(raw));
      if (!route) return say((ai.line || "I can still change my mind.")+" "+choice);
      const lead=ai.line || '';
      const announced=route==='train' ? /\b(?:board(?:ed|ing)?|on board|taking the train|take the train|leave|leaving)\b/i.test(lead)
         : /\b(?:stay|stayed|staying|remain|at the desk)\b/i.test(lead);
      const action=announced?'':route==='train'?"I'm on board. ":"I stayed. ";
      const ending=action+(route==='train'
        ? "For the first time the station is getting smaller."
        : "The other phone is ringing. It's me, from a minute ago.");
      const tail = remember ? "Press nine to save our word for a day, then call back from this number. Or hang up to let it go." : closing;
      return say((ai.line ? ai.line+" " : "")+ending+" It's twelve oh one. "+tail,
        {stage:remember?'ending':'done',route},route==='train'?'train':'ring');
    }
    case 'ending':
      if (digit==='9' && remember) return done("I'll keep "+s.word+" for one day. Ring back when you're ready.",'save');
      return say("Press nine to save our word for a day. Star clears it and starts over. You can also hang up.");
    case 'return': {
      if (!input && digit!=='0') return say("Give me a plan for today. Or press star to start fresh.");
      const answer = ai.line || morningReply(input,s.route);
      return done(answer+" The ink's finally washed off. Thank you for tomorrow.",'erase');
    }
  }
}
export function reminder(s) {
  if (s.stage==='count') return play(s,{}).next;
  return {...s,line:({word:"Still there? Give me a word, or press zero for lantern.",
    story:"How did "+s.word+" get on my hand? Tell me, or press zero.",
    choice,ending:"Nine saves our word for one day. Otherwise I'll let it fade.",
    return:"What should I do with my first morning?"})[s.stage] || closing};
}
