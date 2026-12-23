# The Night Operator

**A telephone play for one caller** · Twilio Voice AI Hackathon · Track 2, The Voice-First NPC · [MIT](LICENSE)

> Night desk. Mira speaking. Wait. Why have I written marigold on my hand?

A station operator forgets you every time the bell rings. The way out is to interrupt her. The number she reaches when you cut in follows her into the story. Your word becomes a melody that finds its way to the next morning.

[Play the scripted rehearsal](https://the-night-operator.onrender.com/) · [Phone demo guide](docs/demo.md) · [ConversationRelay handler](src/relay.mjs) · [Story rules](src/story.mjs)

## Try the two calls

The website has a **Pick up the phone** button for a scripted rehearsal. It runs in your browser. The full version takes an inbound phone call through Twilio. You can play it with the screen off. Use a fictional word, never personal information.

1. Give Mira a word, such as **marigold**. After the bell, invent a reason for the ink on her hand. Try “Your brother put a pressed flower in the timetable so you'd remember him.”
2. Speak **marigold** over the countdown, between five and two. In the browser, click **Interrupt** as she counts. Listen for four notes. If you miss the window, try again. **0** offers a keypad route without a timing requirement.
3. Ask “What do you want?” Listen before you decide. **1** boards the train. **2** keeps Mira at the desk. If you interrupted at three, listen for seat three or extension three.
4. At the desk, press **3** to connect the other phone. A Mira from a minute earlier asks if she ever gets out. Answer her. You can also skip this scene.
5. To let the story end here, hang up. To hear tomorrow, press **9**, wait for confirmation and call back from the same visible number within 24 hours. In the web rehearsal, use **Hang up & call back** in the same tab. The four notes return in a different voice. Make a plan for her first morning to close the story and clear the ticket.

During a phone call, **#** repeats the current line. **✱** clears the saved ticket and restarts. A withheld caller ID can play both routes without the save option.

### Follow one real call

On a configured phone server, open **Follow a live call**. During Mira's opening greeting, press **7** on the phone, then the six digits on your own board. **#** cancels pairing. The code expires after two minutes and works once. Use a fresh board for a second call. Pairing is optional.

The board shows scenes, a reported interruption point, the route, the latest server turn time and whether the last AI attempt used Gemini or a local fallback. It cannot dial, hear audio or display caller IDs, words or transcripts. A separate random browser token reads the board. A code only attaches one call. The board expires after five minutes or a minute after disconnect. Closing it leaves the call running.

## How a call works

```mermaid
sequenceDiagram
  participant C as Caller
  participant T as Twilio Voice
  participant S as Node.js
  participant G as Gemini
  participant R as Redis
  C->>T: Dial the station
  T->>S: Signed POST /voice
  S-->>T: Connect ConversationRelay with one-use ticket
  T->>S: Signed WebSocket /relay and call setup
  S->>R: Look up prior opt-in by keyed caller ID
  S-->>T: Opening or morning scene
  T-->>C: Speak as Mira
  C->>T: Explain the ink
  T->>S: Final transcript
  S->>G: Scene and short caller turn
  G-->>S: Structured reaction, subject to deadline
  S-->>T: Reaction and countdown
  C->>T: Interrupt with word
  T->>S: Played fragment and final transcript
  S-->>T: Four notes and choice
  C->>T: Choose a route and press 9
  T->>S: Keypad events
  S->>R: Save word and route for 24 hours
  R-->>S: Acknowledge write
  S-->>T: Confirm ticket
```

The webhook creates a one-use ticket bound to the Call SID. The WebSocket upgrade and setup must match. The caller's transcript supplies the word. A separate interruption event supplies the fragment that was actually spoken. Only the story engine can combine the two, advance time or authorize a save. A new speech fragment can cancel a pending reply, but only a final transcript or keypad action can advance the scene.

Gemini improvises a line from the current scene, the caller's answer and a small set of cues. A scene can carry a detail like a compass into the next exchange. This detail stays within the call. Questions can pause the action, including on a return call. The same authored rules, local responses and generated 8 kHz sounds are available when a model misses the deadline. A deterministic choice of 24 four-note melodies lets a word sound familiar at dawn without saving an audio file or putting the word in a sound URL.

## Run locally

Use Node.js 24 and the `mira-render` branch. Start in the repository root.

```sh
npm ci
npm test
npm run build
```

Open `dist/Night-Operator.html` to run the scripted rehearsal offline. Tests use local sockets, signed fixtures, generated audio and simulated providers. They require no API keys and incur no call charges.

For a private microphone rehearsal, run `npm run setup`, add a private `GEMINI_API_KEY` to the resulting `.env`, then run `npm start`. Open [the local studio](http://127.0.0.1:3211) in Chrome with headphones. Choose **Talk to Mira** or **Type instead**. The language defaults to English (India) and can be changed under **How to play**. Choose **Use mic** to resume after switching tabs or opening the other line. Keep port 3211 private. Stop with Ctrl+C.

The studio reads `.env` from the current working directory and gives environment variables priority. Earlier installations with a parent `.env` can still run `node mira-v2/start.mjs` from the parent after updating the code. The browser may use an online speech service. The studio sends text to Gemini. Review the [Gemini API terms](https://ai.google.dev/gemini-api/terms). The studio uses browser storage for an optional 24-hour ticket. The public rehearsal uses tab memory that is lost on refresh. Neither shares tickets with the phone.

## Timing and diagnosis

When invoked from the original project folder, use `node mira-v2/start.mjs check` for a single fictional turn. The optional `node mira-v2/start.mjs compare` runs up to two separate probes, one per model. Inside the standalone folder use `node start.mjs check` or `node start.mjs compare`. These commands make real Gemini requests and use API quota. They do not place telephone calls. A single measurement cannot establish typical performance.

The check, voice rehearsal and phone actor use the same 2,600 ms deadline from request start through validation of the JSON reply. Browser and phone timers also include local processing and may run slightly longer. Neither figure measures microphone, network audio or speech playback latency.

The first word, countdown, timing check, keypad, saved ticket and route outcomes are game rules. Gemini supplies a short response to the explanation, interprets decisions and reacts to the morning plan. The browser footer shows the most recent AI attempt. A ticking clock starts after 720 ms if a turn is still pending. A reply or a new input can cut it short. A late reply cannot take over another turn.

| What you see | Meaning and action |
| --- | --- |
| Gemini and a time | A validated response arrived for that turn. |
| Local fallback · time limit | The model missed the deadline. Continue playing. The next eligible turn can use the alternate model. |
| Busy or HTTP 503 | The provider was temporarily unavailable. The next turn can use the alternate. |
| Quota or rate limit | Pause and check the project’s quota. No retry is sent in that turn. |
| Temporary pause | Both models are cooling down or a quota or credential error paused requests. |
| Key rejected or access denied | Verify the project and key privately in AI Studio. |
| Local rate limit | The local browser process caps actor turns at 12 per minute. |
| Network error | Check the connection before testing again. |
| Line failed checks or incomplete reply | The model did not supply a complete, usable line. |

The default model is Gemini 3.5 Flash-Lite. The alternate is Gemini 3.1 Flash-Lite. A timeout or selected server errors pause the affected model for 45 seconds. If the alternate is available the next applicable turn can use it. Both models pause for at least a minute after a quota or credential error. Longer Retry-After values are respected. There is one request at most per improvised turn. Separate model access and latency depend on your Google project. [Model details](https://ai.google.dev/gemini-api/docs/models).

## Phone setup

The local browser rehearsal cannot establish that a phone call works. For live voice, complete [Twilio ConversationRelay onboarding](https://www.twilio.com/docs/voice/conversationrelay/onboarding). Configure an inbound voice number on an eligible account. Check provider rates and credit limits before dialing.

1. Configure GEMINI_API_KEY, PUBLIC_ORIGIN, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and MEMORY_SECRET in private deployment settings. Use a unique random memory secret at least 32 characters long. MONITOR_KEY is optional and should use a separate random value. PUBLIC_ORIGIN must be your exact lowercase HTTPS origin with no path or trailing slash. For SQLite, set MEMORY_DB to a file on a writable persistent volume. On Render follow the steps below.
2. Run `node mira-v2/start.mjs phone` from the original project root or `npm run phone` inside this folder. The default port is 3000. Stop the previous service on that port first. The Dockerfile launches phone mode and needs runtime environment variables. Use a single running instance so that the webhook ticket and its WebSocket reach the same process.
3. Serve the phone service through a public HTTPS origin supporting WebSockets. Configure the number to send incoming calls by HTTP POST to the /voice path. Check /health and /sounds/clock.wav. Health reports configuration only. A successful live call is the acceptance test.
4. Call from a phone and test the timing using your voice. Press 9 to opt in, hang up and call again with the same caller ID. Use **Follow a live call** for a single paired call. An optional administrator view requires MONITOR_KEY and can show events from multiple calls. Keep keys and phone numbers out of screenshots.
5. For a demo, show the actual phone call early. Demonstrate the spoken interruption, the caller’s decision and the return scene. Show an AI response in the event view. Clearly identify any fallback. Keep the submitted public video under three minutes.

## Render deployment

Use a single Docker Web Service on the `mira-render` branch. Leave the Docker command empty. Set `HOST=0.0.0.0`, `PORT=10000` and HTTP health check path `/health`. Render provides the app's public HTTPS URL via `RENDER_EXTERNAL_URL`. Leave `PUBLIC_ORIGIN` unset unless using a custom domain. An old tunnel URL will break Twilio signature verification.

For a public scripted preview on Render, set `ALLOW_RENDER_PREVIEW=true` with all three provider credentials absent. The root page plays in the browser. In preview, `/health` says `rehearsal` and `POST /voice` returns 503. No provider keys enter the page. For phone mode, add all the following private values together in Render's Environment tab and deploy.

| Variable | Source |
| --- | --- |
| GEMINI_API_KEY | Google AI Studio |
| TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN | The Twilio account that owns the incoming number |
| MEMORY_SECRET | A private, stable random value of at least 32 characters. Changing this breaks lookup of existing tickets. |
| UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN | A dedicated Upstash Redis database's HTTPS REST endpoint and **write** token. Choose the Free plan and a nearby region for testing. |

Store each value in its own variable. Optionally set a separate MONITOR_KEY for the live event view. Skip the local file's HOST, PORT and PUBLIC_ORIGIN values. Keep secrets in the service dashboard and out of screenshots, the browser URL and source control.

The public health endpoint supports GET and HEAD and makes no calls to paid APIs. A value of `configured` means the phone settings passed startup checks. Verify access to providers with a real call. Set the Twilio number's inbound webhook to the Render HTTPS address with `/voice` appended, method POST. Set up the number only after checking the deployment you want to use. Check that the word and ending survive a second call from the same caller ID after pressing 9. Complete the morning scene and verify a third call starts fresh.

On Render, the database stores a keyed caller identifier, fictional word and ending only after a caller opts in. Redis expires each record after 24 hours, even while the service sleeps. The server waits for a write acknowledgement before confirming a save. If a lookup fails the story can continue without offering to save. A phone caller can press star to clear the ticket. The browser rehearsal has separate memory.

A configured Redis deployment also sends one read-only PING at startup. The log line `Upstash PING acknowledged.` confirms connectivity at that instant. Verify writes and erasure with the real call sequence above. Review Twilio, model and hosting logs and retention policies separately.

### Handling a sleeping host

A [free Render service](https://render.com/docs/free) can take longer to wake than the [Twilio voice webhook deadline](https://www.twilio.com/docs/usage/webhooks/webhooks-connection-overrides). Before dialing, open the site and wait for it to load. For reliable judging at unpredictable times, use a tested, always-ready host if available. Frequent checks consume shared free hours.

An optional [front desk Function](twilio/platform.cjs) can give a sleeping service time to wake during an incoming call. Deploying this repository alone does **not** install it. It incurs answering time and may incur provider charges. Check your balance and rates first.

1. In Twilio Functions, create a **Protected** Function at `/platform` using the Node 22 or 24 runtime. Copy the Function file into its editor. Set the Function environment variable `STATION_ORIGIN` to your exact public HTTPS server origin. Keep the default Twilio helper library available.
2. Deploy the Function and configure the number's inbound voice webhook to POST to its HTTPS URL instead of directly to the app. A warm service gets a fresh signed Twilio POST to `/voice`. A sleeping one gets bounded checks of `/health`, with short spoken station announcements during the wait. No caller data enters a readiness check. If the service remains unavailable, the line closes after at most five waits.
3. Test both a cold and a warm call, then redial to verify the original caller ID reaches the service. A delay or failed handoff is still possible. Restore the direct webhook if using an always-ready host.

[Twilio ConversationRelay messages](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages) · [TwiML Redirect](https://www.twilio.com/docs/voice/twiml/redirect) · [Functions runtime](https://www.twilio.com/docs/serverless/functions-assets/functions/invocation)
