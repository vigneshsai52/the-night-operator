// Optional protected Twilio Function at /platform. Set STATION_ORIGIN in
// the Function environment. No API keys or user input belong in this URL.
exports.handler = async function(context, event, callback) {
  const twiml = new Twilio.twiml.VoiceResponse();
  const base = String(context.STATION_ORIGIN || '').trim().replace(/\/$/, '');
  const stop = () => {
    twiml.say('The night desk is unavailable. Please try again later.');
    twiml.hangup();
    return callback(null, twiml);
  };
  const notices = [
    'Welcome to the night service. The switchboard is waking up. Stay on the line for Mira, your AI operator.',
    'While you wait, think of a word that could survive midnight. Something you could write on your hand.',
    'The station clock has two hands. Tonight, only one of them seems to be moving.',
    'The last train is still at the platform. We are trying the night desk again.',
    'One last connection attempt. If the line goes quiet, please call again shortly.'
  ];
  const attempt = event.attempt === undefined ? 0 : Number(event.attempt);
  if (!/^https:\/\/[a-z0-9.-]+$/.test(base) || !/^[a-z0-9.-]+$/.test(context.DOMAIN_NAME || '') ||
      !Number.isInteger(attempt) || attempt < 0 || attempt > notices.length) return stop();
  let status;
  try {
    // A public readiness check only. Never proxy the inbound webhook or caller data.
    const res = await fetch(base + '/health', {
      signal: AbortSignal.timeout(1800), redirect: 'error', cache: 'no-store'
    });
    if (res.ok) status = (await res.json()).mode;
    else await res.body?.cancel();
  } catch { /* Cold starts may outlast this attempt. */ }
  if (status === 'configured') {
    // Twilio makes a fresh signed POST to the same endpoint used by direct calls.
    twiml.redirect({method: 'POST'}, base + '/voice');
  } else {
    if (status === 'rehearsal' || attempt >= notices.length) return stop();
    twiml.say(notices[attempt]);
    twiml.pause({length: 6});
    twiml.redirect({method: 'POST'}, 'https://' + context.DOMAIN_NAME + '/platform?attempt=' + (attempt + 1));
  }
  return callback(null, twiml);
};
