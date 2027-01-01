// Only the QA runner's disposable baseline imports this module. No remote test release.
import { join } from 'node:path';
import { readFileSync, createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
const tag = 'v1.17.3';
const repo = 'https://github.com/xTurl/Hulldown-releases/releases';
const prefix = repo + '/download/' + tag + '/';
const name = 'hulldown-1.17.3-full.nupkg';
const root = join(process.env.RUNNER_TEMP,'update');
export default {
  get(options, receive) {
    if (options.hostname !== 'api.github.com' || options.path !== '/repos/xTurl/Hulldown-releases/releases/latest') throw Error('Unexpected request');
    const data = {tag_name:tag,html_url:repo+'/tag/'+tag,
      assets:[name,'Hulldown-update.json','RELEASES','Hulldown-Setup.exe'].map(name=>({name,browser_download_url:prefix+name}))};
    queueMicrotask(()=>receive(Object.assign(Readable.from([Buffer.from(JSON.stringify(data))]),{statusCode:200})));
    return Object.assign(new EventEmitter(),{setTimeout(){}});
  }
};
export async function mockFetch(url,{signal}) {
  if (url === prefix+'Hulldown-update.json') return new Response(readFileSync(join(root,'Hulldown-update.json')));
  if (url !== prefix+name) throw Error('Unexpected URL');
  async function* chunks(){
    for await(const chunk of createReadStream(join(root,name),{highWaterMark:1024*1024})){
      await delay(12,undefined,{signal});
      yield chunk;
    }
  }
  return new Response(Readable.toWeb(Readable.from(chunks())));
}
