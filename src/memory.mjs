import {createHmac} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {validWord} from './story.mjs';

export function callerKey(secret, number) {
  return /^\+[1-9]\d{6,14}$/.test(number) && secret
    ? createHmac('sha256',secret).update(number).digest('hex') : '';
}
export function openMemory(path, now=Date.now) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY, word TEXT NOT NULL, route TEXT NOT NULL, expires INTEGER NOT NULL
    )`);
  const sweep = () => db.prepare('DELETE FROM tickets WHERE expires <= ?').run(now());
  sweep();
  const garbage=setInterval(sweep,60000);
  garbage.unref();
  return {
    get(key) {
      if (!key) return null;
      const row=db.prepare('SELECT word,route FROM tickets WHERE id=? AND expires>?').get(key,now());
      return row && validWord(row.word) && ['train','desk'].includes(row.route) ? {...row} : null;
    },
    save(key,s) {
      if (!key || !validWord(s.word) || !['train','desk'].includes(s.route)) throw Error('invalid_ticket');
      db.prepare('INSERT OR REPLACE INTO tickets VALUES(?,?,?,?)').run(key,s.word,s.route,now()+86400000);
    },
    erase(key) { if(key) db.prepare('DELETE FROM tickets WHERE id=?').run(key); },
    close(){clearInterval(garbage);db.close();}
  };
}
