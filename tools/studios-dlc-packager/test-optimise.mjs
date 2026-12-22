import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import sharp from 'sharp';
import { optimiseAssets, compressionPlan, checkSize, budget } from './optimise.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
const asset = (id, data) => ({ id, kind: 'image', mediaType: 'image/png', path: 'module/assets/'+id+'.png',
  byteSize: data.length, sha256: hash(data) });

test('only verified artwork changes, exact transparency, predictable download metadata', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dlc-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const resolve = p => join(dir, basename(p));
  const pixels = Buffer.alloc(256*128*4);
  for (let i=0; i<pixels.length; i++) pixels[i] = i%4 === 3 ? (i>>2)%256 : 110;
  const png = await sharp(pixels, { raw: { width:256, height:128, channels:4 } }).png({ compressionLevel:0 }).toBuffer();
  const a = asset('cat',png);
  const original = { assets:[a], titleScreen:{logoAssetId:a.id} };
  await writeFile(resolve(a.path),png);
  const module = structuredClone(original);
  assert.equal((await optimiseAssets(module,resolve)).images,1);
  const out = module.assets[0];
  const bytes = await readFile(resolve(out.path));
  assert.deepEqual(out, { ...a, path:'module/assets/cat.webp', mediaType:'image/webp', sha256:hash(bytes), byteSize:bytes.length });
  assert.ok(bytes.length < png.length);
  const decoded = await sharp(bytes).ensureAlpha().raw().toBuffer();
  assert.equal(decoded.length, pixels.length);
  for (let i=0; i<decoded.length; i+=4) {
    assert.equal(decoded[i+3], pixels[i+3]);
    if (decoded[i+3]) assert.deepEqual(decoded.subarray(i,i+3),pixels.subarray(i,i+3));
  }
  assert.deepEqual(await readFile(resolve(a.path)),png);
  assert.equal(compressionPlan(module).size,0);
  a.sha256 = '0'.repeat(64);
  await assert.rejects(optimiseAssets(original,resolve),/mismatch/);
});

test('preserve scenes, shared assets, fallback, animation, audio and path collisions', () => {
  const assets = ['bg','scene','map','fallback','clip','music','star','duplicate','sky'].map(id=>asset(id,'x'));
  Object.assign(assets[4],{mediaType:'image/webp',path:'module/assets/clip.webp'});
  Object.assign(assets[5],{kind:'audio',mediaType:'audio/mpeg'});
  assets[7].path='module/assets/star.webp';
  const m = { assets, chapters:[{panorama:'bg',livingScene:{layer:'scene'},musicAssetId:'music',sceneAnimations:['clip']}],
    map:{ livingMap:{layers:['map']}, backgroundAssetId:'fallback' }, art:['bg','star','sky','clip','scene'] };
  assert.deepEqual([...compressionPlan(m).keys()], ['sky']);
});

test('video tools load and are capable of H.264 encoding', () => {
  execFileSync(process.env.PYTHON || 'python', ['-c','import av, numpy; av.Codec("libx264","w")']);
});

test('strictly below 800 decimal MB for Jurassic Rescue, warning for other modules', () => {
  assert.equal(budget,800000000);
  checkSize('jurassic-rescue',budget-1);
  assert.throws(()=>checkSize('jurassic-rescue',budget),/below 800 MB/);
  assert.doesNotThrow(()=>checkSize('test-title',budget));
});
