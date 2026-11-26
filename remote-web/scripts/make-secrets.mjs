// Generates the two secrets and the hashes the server stores.
//
//   npm run secrets                 new device secret + new random passphrase
//   npm run secrets -- --own        new device secret + a passphrase you type in
//   npm run secrets -- --sender     only a new sender passphrase (to revoke the old one)
//
// Put the *hashes* in Vercel's environment variables. Put the device secret in the app,
// and give the passphrase to your trusted person. Nothing here is sent anywhere.

import { randomBytes, randomInt } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { hashPassphrase, sha256Hex } from '../lib/auth.js';

const args = new Set(process.argv.slice(2));
const senderOnly = args.has('--sender');

// No 0/o, 1/l/i: easy to read out and type on a phone keyboard.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
function randomPassphrase() {
  const group = () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return [group(), group(), group(), group()].join('-'); // ~98 bits
}

async function askPassphrase() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question('Passphrase for your trusted person (at least 12 characters): ')).trim();
  rl.close();
  if (answer.length < 12) {
    console.error('Too short. Use at least 12 characters, or run without --own for a random one.');
    process.exit(1);
  }
  return answer;
}

const passphrase = args.has('--own') ? await askPassphrase() : randomPassphrase();
const passphraseHash = await hashPassphrase(passphrase, randomBytes(16));

console.log('');
if (!senderOnly) {
  const deviceSecret = randomBytes(32).toString('base64url');
  console.log('DEVICE SECRET  (type into the app: Settings → Remote trigger → Device secret)');
  console.log(`  ${deviceSecret}`);
  console.log('');
  console.log('Vercel env var DEVICE_SECRET_SHA256');
  console.log(`  ${sha256Hex(deviceSecret)}`);
  console.log('');
}
console.log('SENDER PASSPHRASE  (give this to your trusted person, privately)');
console.log(`  ${passphrase}`);
console.log('');
console.log('Vercel env var SENDER_PASSPHRASE_HASH');
console.log(`  ${passphraseHash}`);
console.log('');
console.log('After changing env vars on Vercel, redeploy so they take effect.');
