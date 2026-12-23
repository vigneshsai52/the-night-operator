import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
export function bundle(served=false,phone=false){
  const shared=['src/story.mjs','src/sounds.mjs'].map(path=>read(path).replace(/^export /gm,'')).join('\n');
  return read('web/index.html')
    .replace('/*STYLE*/',()=>read('web/style.css'))
    .replace('<!--STATION-->',()=>read('web/station.svg'))
    .replace('/*APP*/',()=>"'use strict';\nconst served="+served+", phone="+phone+";\n"+shared+'\n'+read('web/app.js'));
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  mkdirSync('dist',{recursive:true});
  writeFileSync('dist/Night-Operator.html',bundle());
  console.log('Wrote dist/Night-Operator.html');
}
