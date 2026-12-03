import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeVaultBytes, resolveVaultBuffer } from './vault.ts';

function encodeWithKey(bytes, salt = 0x12345678) {
  const out = new Uint8Array(4 + bytes.length);
  out[0] = salt & 0xff;
  out[1] = (salt >>> 8) & 0xff;
  out[2] = (salt >>> 16) & 0xff;
  out[3] = (salt >>> 24) & 0xff;
  let state = (0x9e3779b9 ^ salt) >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    const keyByte = ((z ^ (z >>> 16)) >>> 0) & 0xff;
    out[4 + i] = bytes[i] ^ keyByte;
  }
  return out;
}

test('vault round-trip restores original payload cleanly', () => {
  const sample = new Uint8Array([82, 73, 70, 70, 0, 1, 2, 3, 87, 69, 66, 80, 255, 128]);
  const scrambled = encodeWithKey(sample);
  assert.notEqual(String.fromCharCode(...scrambled.slice(4, 8)), 'RIFF');
  const decoded = decodeVaultBytes(scrambled.buffer);
  assert.deepEqual(Array.from(decoded), Array.from(sample));
});

test('resolveVaultBuffer decodes inlined data URLs cleanly without fetch', async () => {
  const sample = new Uint8Array([82, 73, 70, 70, 9, 8, 7, 6, 87, 69, 66, 80]);
  const scrambled = encodeWithKey(sample);
  const b64 = Buffer.from(scrambled).toString('base64');
  const origFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error('fetch must not be called for data URLs');
  };
  try {
    const outBuf = await resolveVaultBuffer(`data:application/octet-stream;base64,${b64}`);
    assert.deepEqual(Array.from(new Uint8Array(outBuf)), Array.from(sample));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('all vault entries on disk are extensionless and scrambled with valid headers after decode', () => {
  const dir = join(process.cwd(), 'src', 'vault');
  assert.ok(existsSync(dir));
  const files = readdirSync(dir);
  assert.equal(files.length, 15);
  for (const name of files) {
    assert.ok(!name.includes('.'), `Vault entry must be extensionless: ${name}`);
    const buf = readFileSync(join(dir, name));
    const headRaw = String.fromCharCode(...buf.slice(0, 4));
    assert.notEqual(headRaw, 'RIFF');
    assert.notEqual(headRaw, 'OggS');
    const decoded = decodeVaultBytes(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const magic = String.fromCharCode(...decoded.slice(0, 4));
    assert.ok(magic === 'RIFF' || magic === 'OggS', `Unexpected decoded magic ${magic} for ${name}`);
  }
});
