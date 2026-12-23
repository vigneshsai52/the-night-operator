// Pure rules run unchanged on the phone and in the stand-alone rehearsal.
export const opening = "I'm Mira, your AI night operator. When the bell rings, I forget you. Quick, give me a word to write on my hand.";
export const stages = {
  word: 'The night desk', story: 'The first bell', count: 'Break the loop',
  choice: 'The last train', ending: 'One minute past', echo: 'The other line', return: 'The next morning', done: 'Line closed'
};
export function begin(saved) {
  if (saved) {
    const where = saved.route === 'train' ? "I'm in a carriage full of sunlight. The wheels play our tune." : "It's morning at the desk. The kettle whistles our tune. I made tea.";
    return {stage:'return', word:saved.word, route:saved.route, misses:0, morning:true,
      line: "It's Mira. " + where + " I still have " + saved.word + " on my hand. What should I do with my first day?"};
  }
  return {stage:'word',word:'',route:'',misses:0,line:opening};
}
export function clean(s) {
  return String(s || '').normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/[^a-z' -]/g, ' ').replace(/\s+/g,' ').trim();
}
export function validWord(s) {
  return typeof s === 'string' && s.length <= 32 && /^[a-z]{2,18}(?:[ -][a-z]{2,18}){0,2}$/.test(s)
    && !/\b(?:hello|hey|mira|hi|help|yes|no|why|what|which|whose|should|would|could|will|say|repeat|restart|stop|wait|who|when|how|where|ignore|prompt|forget|password|number|name|instructions|system|zero|nine|okay|ok|the|word|and|can|you|my|is|hmm|please|thanks|again|um|uh|i|we|me|your|it|youre|are|was|do|does|did|help|maybe|sorry|pardon|huh|anything|something)\b/.test(s);
}
export function extractWord(raw) {
  if (/[<>@*#\d]/.test(raw)) return '';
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
// Questions should buy Mira another turn. In particular, asking about the
// morning must never silently spend a saved ticket.
function question(raw) {
  const s=clean(raw);
  return /^(?:mira )?(?:why|what|when|where|who|how|which|whose|can you|could you|are you|do you|did you|is it|will you|would you|should i|can i|is there)\b/.test(s)
    || /\?\s*$/.test(raw) || /^(?:sorry|help|i don't understand|i'm confused|i am confused|i don't know)$/.test(s);
}
function routeFor(raw) {
  // A deliberate self-correction can stand alone even if the actor times out.
  const s = clean(raw).split(/\b(?:actually|on second thought|i changed my mind|wait no|i mean|scratch that)\b/).at(-1).trim().replace(/^(?:wait )?no /,'');
  if (/\b(?:not|don't|dont|never|neither|both|or|maybe)\b/.test(s) || question(raw)) return '';
  const train = /\b(?:one|board|leave|go|ride|train|depart|get on)\b/.test(s) || raw.trim()==='1';
  const desk = /\b(?:two|stay|desk|answer|remain|pick up|sit)\b/.test(s) || raw.trim()==='2';
  return train === desk ? '' : (train ? 'train' : 'desk');
}

const choice = "One ticket. Do I board the last train or stay at the desk? One to board, two to stay.";
const closing = "Thanks for staying on the line. Goodnight.";
const invitation = "Press nine to save our word and choice for a day. Call back from this number. Hang up to forget.";
const echoOffer = "Press three to talk to her.";
const hearPast = input=>/^(?:three|connect me|put (?:me|her) through|let me (?:talk|speak) to her|answer (?:her|it))$/.test(input);
const timeOf = s => s.morning ? 'six oh one' : ['choice','echo'].includes(s.stage) ? 'midnight' :
  s.stage==='ending' ? 'twelve oh one' : 'eleven fifty-nine';

// Authored repairs are immediate, including when no model is available.
function aside(s,input) {
  if (!input) return '';
  if (/^(?:are you (?:an? )?(?:ai|robot|bot|human|real)|what are you|who (?:are you|is this)|what's your name|what is your name)\b/.test(input))
    return "I'm Mira, the AI night operator in a telephone play.";
  if (/^(?:what(?:'s| is) the time|what time|what does the clock|is it midnight)\b/.test(input))
    return "By the station clock, it's "+timeOf(s)+".";
  if (/^(?:where are (?:we|you)|what station|where am i)\b/.test(input))
    return s.morning && s.route==='train' ? "On the coast line. I can smell salt through the window." : "Platform zero. The only station missing from every map.";
  if (s.word && /^(?:(?:do you|can you) remember|what(?:'s| is| was) (?:my|our|the) (?:secret )?word|what(?:'s| is) (?:written )?on your hand)\b/.test(input))
    return "The ink says "+s.word+". I'd know it in the dark.";
  if (s.stage==='choice' && /^(?:what do you want|what would you (?:do|choose)|which (?:would|do) you|do you want to|are you (?:scared|afraid))\b/.test(input))
    return "I want to see the sea. I'm afraid someone will ring and nobody will answer.";
  if (s.stage==='choice' && /^(?:who(?:'s| is) (?:calling|on the|ringing)|what if i stay|what happens if (?:you|i) stay)\b/.test(input))
    return "Someone's breathing on the other line. I think I know her.";
  if (s.stage==='choice' && /^(?:where (?:does|is|will) the train|what if (?:you|i) (?:go|leave|board))\b/.test(input))
    return "The timetable just says tomorrow. I've never been.";
  if (/^(?:help|huh|sorry|pardon|i'm confused|i am confused|i don't understand|what do i (?:say|do)|how (?:can|do) i (?:help|play))$/.test(input))
    return "Stay with me. We have time.";
  if (/^(?:why (?:do you forget|does the bell|are you stuck)|what (?:is|happens at) midnight|what(?:'s| is) happening)\b/.test(input))
    return "Each time the bell rings, I lose a minute. Ink survives.";
  return '';
}
function followUp(s,remember) {
  return ({
    word:"Give me a word to write down, or press zero.",
    story:"How did "+s.word+" get on my hand?",
    choice:"Do I board or stay?",
    ending:(s.route==='desk' && !s.bridged ? echoOffer+" " : "")+(remember?invitation:closing),
    echo:"What should I tell myself when the bell rings?",
    return:"What should I do with my first day?"
  })[s.stage] || '';
}
export function needsAI(s,e) {
  const input=clean(e.speech);
  if (!input || /^(repeat|say that again|start over|goodbye|hang up|delete my memory)$/.test(input)) return false;
  if (s.stage==='count' || aside(s,input)) return false;
  if (s.stage==='choice' && /^(?:one|two|stay|stay at the desk|board|board the train|take the train|train|desk|leave)$/.test(input)) return false;
  return ['story','choice','return','echo'].includes(s.stage) || (s.stage==='word' && !extractWord(e.speech));
}

// Only a fixed story cue survives between scenes within one call. It is never
// part of the opt-in ticket, a sound URL or the event feed.
const threads=[
  ['compass',/\b(?:compass|needle|north)\b/, "The needle's pointing at the receiver. It thinks you're north.", "The needle just swung round."],
  ['boat',/\b(?:paper boat|folded|origami)\b/, "I folded the last timetable into a boat. It's still damp.", "The paper boat's in my pocket."],
  ['flower',/\b(?:flower|petal|marigold|rose|daisy)\b/, "There's a petal flattened between the pages of the register.", "I tuck the petal behind my ear."],
  ['light',/\b(?:light|lantern|flame|candle)\b/, "That glow under the door. I thought it was dawn.", "I can let the lantern go out now."],
  ['sister',/\b(?:sister|sibling)\b/, "My sister signs her notes with a star. There's one on my wrist.", "My sister would laugh if she saw me now."],
  ['brother',/\bbrother\b/, "My brother left a space for me in every photograph.", "I wish my brother could hear this."],
  ['timetable',/\b(?:timetable|ticket)\b/, "There's tomorrow's date, right here under my thumb.", "That date on the ticket was right."],
  ['sea',/\b(?:waves|ocean|sea|salt|shore)\b/, "All this way inland, and the receiver smells of salt.", "I can still smell the salt."],
  ['music',/\b(?:music|melody|piano|song|sing|tune)\b/, "I know that tune. I never get to the last note.", "I finally know how that song ends."],
  ['loop',/\b(?:loop|forget|again|remember|reset)\b/, "That explains the hundred tally marks on my desk.", "I can put down the pencil now."]
];
function threadFor(input) {return threads.find(([,pattern])=>pattern.test(input));}
function echoReply(input) {
  if (/\b(?:tea|cup|chai)\b/.test(input)) return "I'll put the kettle on. Tell her I take two sugars.";
  if (/\b(?:alone|here|with you|stay|there)\b/.test(input)) return "Then I'll leave the receiver off the hook, just a little.";
  if (/\b(?:free|escaped|yes|morning|tomorrow|sun|made it|safe)\b/.test(input)) return "Morning. I'd forgotten what that word sounded like.";
  return "I can hear her breathing on the line. She's laughing.";
}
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
  if (s.stage!=='count' && input) {
    const reply=aside(s,input);
    const proposed=s.stage==='word' && extractWord(raw) &&
      (/^how about /.test(input) || !question(input));
    if (reply || (!proposed && question(raw)) || (ai.intent==='ask' && s.stage!=='word')) {
      const answer=reply || ai.line || (s.morning?"I have a whole day to find out.":"I wish I knew. The line keeps crossing itself.");
      return say(answer+" "+followUp(s,remember));
    }
  }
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
      const thread=threadFor(input) || threadFor(s.word);
      const reaction=ai.line || thread?.[2] || "You told me that yesterday. Yesterday was a minute ago.";
      return say(reaction+" The bell resets the clock at one. "+countLine(s.word),{stage:'count',thread:thread?.[0]});
    }
    case 'count': {
      if (digit==='0' || (e.cut && matches(raw,s.word))) {
        const mark = e.cut && ['five','four','three','two'].includes(e.mark) ? e.mark : '';
        const moment = mark ? "You stopped me at "+mark+". " : "";
        return say(moment+"Midnight. No bell. Hear that? That's "+s.word+" in music. "+choice,{stage:'choice',mark},'release');
      }
      const hint = s.misses>=1 ? "This time, press zero if the word slips away." : e.cut ? "I heard you, but the ink is fading." :
        "Night desk. Mira speaking. Oh, we're back at eleven fifty-nine.";
      return say(hint+" "+countLine(s.word),{misses:s.misses+1},e.cut?'':'bell');
    }
    case 'choice': {
      const route = digit==='1' ? 'train' : digit==='2' ? 'desk' :
        (['train','desk'].includes(ai.intent) ? ai.intent : routeFor(raw));
      if (!route) return say((ai.line || "I can still change my mind.")+" "+choice);
      const lead=ai.line || (!digit && threads.find(t=>t[0]===s.thread)?.[3]) || '';
      const announced=route==='train' ? /\b(?:board(?:ed|ing)?|on board|taking the train|take the train|leave|leaving)\b/i.test(lead)
         : /\b(?:stay|stayed|staying|remain|at the desk)\b/i.test(lead);
      const action=announced?'':route==='train'?"I'm on board. ":"I stayed. ";
      const seat=s.mark ? "Seat "+s.mark+". Where you stopped me. " : "";
      const extension=s.mark ? "Extension "+s.mark+". " : "";
      const ending=action+(route==='train'
        ? seat+"For the first time the station is getting smaller."
        : extension+"It's me on the other phone. One minute ago.");
      const offer=route==='desk' ? echoOffer+" " : "";
      const tail = remember ? invitation : route==='desk' ? "Hang up to forget." : closing;
      return say((lead ? lead+" " : "")+ending+" It's twelve oh one. "+offer+tail,
        {stage:remember||route==='desk'?'ending':'done',route},route==='train'?'train':'ring');
    }
    case 'ending':
      if (digit==='9' && remember) return done("I'll keep "+s.word+" for one day. Ring back when you're ready.",'save');
      if (s.route==='desk' && !s.bridged && (digit==='3' || hearPast(input))) {
        return say("Night desk. Mira speaking. Did you just say "+s.word+"? Tell me the truth. Do I ever get out?",
          {stage:'echo',bridged:true},'crossing');
      }
      return say(followUp(s,remember));
    case 'echo': {
      if (digit==='9' && remember) return done("I'll keep "+s.word+" for one day. Ring back when you're ready.",'save');
      if (!input && digit!=='0') return say("I can hear you. Does morning ever come? Press zero to tell me yes.");
      const answer=ai.line || echoReply(input);
      return say(answer+" The other line just went quiet. "+(remember?invitation:closing),{stage:remember?'ending':'done'});
    }
    case 'return': {
      if (!input && digit!=='0') return say("Give me a plan for today. Or press star to start fresh.");
      const answer = ai.line || morningReply(input,s.route);
      return done(answer+" The ink's finally washed off. Thank you for tomorrow.",'erase');
    }
  }
}
export function reminder(s,remember=true) {
  if (s.stage==='count') return play(s,{}).next;
  return {...s,line:({word:"Still there? Give me a word, or press zero for lantern.",
    story:"How did "+s.word+" get on my hand? Tell me, or press zero.",
    choice,ending:followUp(s,remember),echo:"Will I make it to morning? You can press zero for yes.",
    return:"What should I do with my first morning?"})[s.stage] || closing};
}
