import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
const key=()=>randomBytes(32).toString('hex');
const settings=readFileSync('.env.example','utf8').replace(/^MEMORY_SECRET=$/m,'MEMORY_SECRET='+key())
  .replace(/^MONITOR_KEY=$/m,'MONITOR_KEY='+key());
try {
  writeFileSync('.env',settings,{flag:'wx',mode:0o600});
  console.log('Created .env with fresh local secrets. Fill in PUBLIC_ORIGIN, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and GEMINI_API_KEY.');
} catch (err) {
  if(err.code!=='EEXIST') throw err;
  console.log('Keeping the existing .env unchanged.');
}
