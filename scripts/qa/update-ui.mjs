import assert from 'node:assert/strict';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

assert.equal(process.platform, 'win32');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
const after = process.argv.includes('after');
const version = after ? '1.17.3' : '1.17.2';
const dir = join(process.env.APPDATA,'hulldown');
const binary = join(process.env.LOCALAPPDATA,'hulldown','app-'+version,'hulldown.exe');
writeFileSync(join(dir,'app-state.json'),JSON.stringify({lastSeenVersion:version}));
const portFile = join(dir,'DevToolsActivePort');
rmSync(portFile,{force:true});
const child = spawn(binary,['--disable-gpu','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0'],{stdio:'ignore'});
const exited = once(child,'exit');
const deadline = setTimeout(()=>{child.kill();throw Error('Desktop test timed out');},150000);
let ws;
try {
  let tab;
  for(let i=0;i<200 && !tab;i++){
    assert.equal(child.exitCode,null);
    await delay(120);
    try {
      const port=Number.parseInt(readFileSync(portFile,'utf8'));
      const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
      tab=pages.find(p=>p.type==='page' && p.url.startsWith('file:'));
    } catch { /* Wait for the isolated window. */ }
  }
  assert(tab);
  ws=new WebSocket(tab.webSocketDebuggerUrl);
  await once(ws,'open');
  let id=0;
  async function evaluate(expression){
    ws.send(JSON.stringify({id:++id, method:'Runtime.evaluate', params:{expression,awaitPromise:true,returnByValue:true}}));
    for(;;){
      const [msg]=await once(ws,'message');
      const reply=JSON.parse(msg.data);
      if(reply.id!==id)continue;
      assert(!reply.error && !reply.result.exceptionDetails,JSON.stringify(reply));
      return reply.result.result.value;
    }
  }
  async function waitFor(expression){
    for(let i=0;i<250;i++){
      const value=await evaluate(expression);
      if(value)return value;
      await delay(80);
    }
    throw Error('Wait failed: '+expression+' banner='+await evaluate("document.querySelector('.update-bar')?.innerText"));
  }
  await waitFor('!!window.api && !!document.body.innerText.trim()');
  assert.equal(await evaluate('window.api.getAppVersion()'),version);
  assert.equal(await evaluate('window.api.getBattlesCount()'),1);
  assert.equal(await evaluate("window.api.getSessionReview({period:'library'}).then(r=>r.rows[0].damage)"),2345);
  console.log(version,'verified renderer, preload, and stored battle after source removal');
  const btn = text => "[...document.querySelectorAll('.update-bar button')].find(b=>!b.disabled&&b.innerText.trim()==="+JSON.stringify(text)+")";
  const click = async text => { await waitFor('!!'+btn(text)); await evaluate(btn(text)+'.click()'); };
  if(!after) {
    await click('Update now');
    const bar = "document.querySelector('.update-bar progress')?.value";
    const first = await waitFor(bar);
    assert(first<100);
    await click('Cancel');
    console.log('Cancelled at',first,'%');
    await click('Update now');
    const second=await waitFor(bar);
    assert(second<100);
    await waitFor('!!'+btn('Restart and install'));
    assert.equal(await evaluate('window.api.getAppVersion()'),version);
    console.log('Signed package downloaded and verified, waiting for explicit restart');
    await click('Restart and install');
    for(let i=0;i<900 && child.exitCode===null;i++){
      await delay(100);
      if(ws.readyState===1 && i%10===0){
        const text=await evaluate("document.querySelector('.update-bar')?.innerText");
        if(text?.includes('failed'))throw Error(text);
      }
    }
  } else {
    ws.send(JSON.stringify({id:++id,method:'Browser.close'}));
  }
  assert.equal((await exited)[0],0);
} finally {
  clearTimeout(deadline);
  ws?.close();
  if(child.exitCode===null)child.kill();
}
