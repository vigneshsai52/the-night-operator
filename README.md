# The Night Operator

[MIT license](LICENSE) · Track 2 · A telephone play for one caller

The bell rings at midnight. Mira forgets the last minute of her shift. Give her a word to write on her hand. Interrupt her countdown with that word and she can tell you where you stopped her. Leave on the last train or answer the phone at the desk. With permission, Mira will remember the choice when you call back.

## Start from an existing installation

If you installed the earlier Night Operator project and have a working Gemini key, extract the ZIP into the original project folder. Leave your existing .env and node_modules in place. Open Command Prompt there.

```bat
node mira-v2/start.mjs
```

Open [the new voice rehearsal](http://127.0.0.1:3211) in desktop Chrome. Port 3210 belongs to the earlier version. The two browser versions keep separate tickets. No public tunnel or phone number is needed to rehearse locally. Keep port 3211 private.

## Start from this folder as a standalone repository

Use Node 24 and run these commands inside mira-v2.

```sh
npm ci
npm run setup
```

Add GEMINI_API_KEY to the generated .env locally. Keep it private. Then run the following.

```sh
npm test
npm start
```

The launcher reads .env from the current working directory. Environment variables take precedence. In either installation, Ctrl+C stops the server.

## Rehearse

1. Use headphones. Click **Talk to Mira** and allow the microphone. Wait for **Listening**. The language defaults to English (India). You can change it under **How to play**. Switch back to **Use mic** after leaving the tab.
2. Give her a word like “lantern”. After the bell, explain how the word got there. Try “It’s the only light that survives midnight.”
3. Say “lantern” while she is counting, before one. Notice the number on the ticket. An interruption alone cannot win. The final recognition result must contain the word. For accessibility, 0 bypasses this challenge.
4. Tell her to stay at the desk. Press 9 to remember your decision, then call back. On the next morning suggest making a second cup of tea for the woman who called at midnight.
5. Try again with a different word and the train route. Use **Clear & restart** to erase an optional saved ticket.

If the microphone is unavailable, choose **Type instead**. Your browser may use an online speech service. The app sends text to Gemini and keeps no audio recordings. Use fictional details and review [Gemini API terms](https://ai.google.dev/gemini-api/terms). Browser memory uses local storage. A saved ticket contains only a word, a route and an expiry. It is valid for up to a day. Completing the morning scene clears it.

## Timing and diagnosis

When invoked from the original project folder, use `node mira-v2/start.mjs check` for a single fictional turn. The optional `node mira-v2/start.mjs compare` runs up to two separate probes, one per model. Inside the standalone folder use `node start.mjs check` or `node start.mjs compare`. These commands make real Gemini requests and use API quota. They do not place telephone calls. A single measurement cannot establish typical performance.

The check, voice rehearsal and phone actor use the same 2,600 ms deadline from request start through validation of the JSON reply. Browser and phone timers also include local processing and may run slightly longer. Neither figure measures microphone, network audio or speech playback latency.

The first word, countdown, timing check, keypad, saved ticket and route outcomes are game rules. Gemini supplies a short response to the explanation, interprets decisions and reacts to the morning plan. The browser footer shows the most recent AI attempt. A preemptible clock sound starts after 720 ms if a turn is still pending. A reply or a new input can cut it short. A late reply cannot take over another turn.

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

1. Configure GEMINI_API_KEY, PUBLIC_ORIGIN, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and MEMORY_SECRET in private deployment settings. Use a unique random memory secret at least 32 characters long. MONITOR_KEY is optional and should use a separate random value. PUBLIC_ORIGIN must be your exact lowercase HTTPS origin with no path or trailing slash. Set MEMORY_DB to a file on a writable persistent volume.
2. Run `node mira-v2/start.mjs phone` from the original project root or `npm run phone` inside this folder. The default port is 3000. Stop the previous service on that port first. The Dockerfile launches phone mode and needs runtime environment variables. Use a single running instance so that the webhook ticket and its WebSocket reach the same process.
3. Serve the phone service through a public HTTPS origin supporting WebSockets. Configure the number to send incoming calls by HTTP POST to the /voice path. Check /health and /sounds/clock.wav. Health reports configuration only. A successful live call is the acceptance test.
4. Call from a phone and test the timing using your voice. Press 9 to opt in, hang up and call again with the same caller ID. The optional **Live view** on the phone service uses MONITOR_KEY to display recent events. Keep keys and phone numbers out of screenshots.
5. For a demo, show the actual phone call early. Demonstrate the spoken interruption, the caller’s decision and the return scene. Show an AI response in the event view. Clearly identify any fallback. Keep the submitted public video under three minutes.

## Architecture

A signed Twilio POST creates a one-use ticket bound to the Call SID. The signed WebSocket upgrade and setup must match. The phone service verifies interruption timing using Twilio’s played fragment. The browser uses its own speech-start event and the current spoken number. Both transports share the same game and actor. [ConversationRelay messages](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages).

The model cannot grant a successful interruption or save memory. The phone database uses a keyed caller identifier and deletes expired records. Withheld numbers cannot save. The monitor has no need for raw transcripts or caller numbers. Review hosting and provider logs separately. The browser rehearsal is loopback-only and uses a separate origin and memory store.

Offline tests use mock model responses, local WebSockets, signed test fixtures and generated audio. Run `npm test` inside this folder. For an offline scripted copy without microphone or Gemini, run `npm run build` and open the resulting dist/Night-Operator.html.
