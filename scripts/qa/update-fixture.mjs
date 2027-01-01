import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

assert.equal(process.platform, 'win32');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.env.WG_API_KEY, 'offline-qa');
const root = join(process.env.RUNNER_TEMP, 'update');
const build = () => execFileSync('cmd.exe', ['/c', 'npm run make:windows'], {stdio:'inherit'});
if (process.argv[2] === 'target') {
  mkdirSync(root);
  const keys = generateKeyPairSync('ed25519');
  process.env.HULLDOWN_UPDATE_PUBLIC_KEY = keys.publicKey.export({format:'der',type:'spki'}).toString('base64');
  writeFileSync(join(root, 'public.txt'), process.env.HULLDOWN_UPDATE_PUBLIC_KEY);
  build();
  for (const name of ['RELEASES','hulldown-1.17.3-full.nupkg']) copyFileSync(join('out/make/squirrel.windows/x64',name), join(root,name));
  execFileSync(process.execPath, ['scripts/windows-update.mjs','sign',root], {
    stdio:'inherit',
    env:{...process.env,WINDOWS_UPDATE_PRIVATE_KEY:keys.privateKey.export({type:'pkcs8',format:'der'}).toString('base64')},
  });
  console.log('Prepared signed target on the runner only.');
} else {
  process.env.HULLDOWN_UPDATE_PUBLIC_KEY = readFileSync(join(root,'public.txt'),'utf8');
  function substitute(file, before, after) {
    const source = readFileSync(file, 'utf8');
    assert(source.includes(before));
    writeFileSync(file, source.replace(before, after));
  }
  substitute('src/main/services/updater.ts',"import https from 'https';","import https from '../../../scripts/qa/mock-release.mjs';");
  substitute('src/main/services/windows-update.ts',"import { app, autoUpdater }", "import { mockFetch as fetch } from '../../../scripts/qa/mock-release.mjs';\nimport { app, autoUpdater }");
  build();
}
