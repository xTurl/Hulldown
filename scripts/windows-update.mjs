// The private key is available only in the release jobs, never to the maker.
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , command, folder] = process.argv;
const encoded = process.env.WINDOWS_UPDATE_PRIVATE_KEY;
const key = encoded && createPrivateKey({ key: Buffer.from(encoded.trim(), 'base64'), format: 'der', type: 'pkcs8' });
if (key && key.asymmetricKeyType !== 'ed25519') throw Error('Expected an Ed25519 update key.');
const publicKey = key ? createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64') : '';
if (command === 'public') {
  if (!key) console.error('No update key configured. Windows will offer manual downloads only.');
  console.log(publicKey);
} else if (command === 'sign' && folder) {
  if (!key || publicKey !== process.env.HULLDOWN_UPDATE_PUBLIC_KEY) throw Error('Update signing key mismatch.');
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Expected a stable version.');
  const name = 'hulldown-' + version + '-full.nupkg';
  const file = readFileSync(join(folder, name));
  const size = file.length;
  const legacy = createHash('sha1').update(file).digest('hex').toUpperCase();
  const entry = readFileSync(join(folder, 'RELEASES'), 'utf8').trim();
  if (!size || size > 512 * 1024 * 1024 || entry !== [legacy, name, size].join(' '))
    throw Error('Unexpected Squirrel release entry.');
  const sha256 = createHash('sha256').update(file).digest('hex');
  const signature = sign(null, Buffer.from([name, size, sha256].join('\n')), key).toString('base64');
  writeFileSync(join(folder, 'Hulldown-update.json'), JSON.stringify({ version, size, sha256, signature }));
} else {
  throw Error('Expected public or sign DIR.');
}
