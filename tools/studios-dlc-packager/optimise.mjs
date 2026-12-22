import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import sharp from 'sharp';

const run = promisify(execFile);
const videoTool = fileURLToPath(new URL('./optimise-video.py', import.meta.url));
const hash = buffer => createHash('sha256').update(buffer).digest('hex');
export const budget = 800_000_000;

export function checkSize(moduleId, bytes) {
  if (bytes < budget) return;
  const message = `Download is ${bytes.toLocaleString('en-US')} bytes. Target is below 800 MB. Review the largest videos and artwork.`;
  if (moduleId === 'jurassic-rescue') throw new Error(message);
  console.warn('::warning::' + message);
}

// Only transform files referenced by asset ID. Preserve fixed paths, scene masks,
// the original flat fallback, map layers and legacy puzzle sizing information.
export function compressionPlan(definition) {
  const refs = new Map();
  function visit(value, key) {
    if (typeof value === 'string') {
      if (!refs.has(value)) refs.set(value, []);
      refs.get(value).push(key);
    } else if (value && typeof value === 'object') {
      for (const [name, child] of Object.entries(value)) visit(child, key + '.' + name);
    }
  }
  const { assets, localization, ...content } = definition;
  visit(content, '');
  const paths = new Set(assets.map(a => a.path.toLowerCase()));
  const plan = new Map();
  for (const a of assets) {
    const uses = refs.get(a.id);
    if (!uses || refs.has(a.path) || !a.byteSize || !a.sha256 || !a.path.startsWith('module/assets/')) continue;
    if (uses.some(k => /panorama|parallax|living(Scene|Map)|sceneAnimation|\.map\.background|\.puzzles\..*\.(board|completed|piece)AssetId/i.test(k))) continue;
    if (a.kind === 'video' && a.mediaType === 'video/mp4' && /\.mp4$/i.test(a.path)) {
      plan.set(a.id, { type: 'video', path: a.path });
    } else if (a.kind === 'image' && ['image/png','image/jpeg'].includes(a.mediaType) && /\.(png|jpe?g)$/i.test(a.path)) {
      const path = a.path.replace(/\.[^.]+$/, '.webp');
      if (paths.has(path.toLowerCase())) continue;
      paths.add(path.toLowerCase());
      plan.set(a.id, { type: 'image', path, lossless: uses.some(k => /logoAssetId$/i.test(k)) });
    }
  }
  return plan;
}

// Compare visible colour and local luminance in 8x8 blocks. Alpha is exact.
function acceptable(a, b, width, height, lossless) {
  if (a.length !== b.length || a.length !== width * height * 4) return false;
  let error = 0, samples = 0, similarity = 0, blocks = 0;
  for (let y = 0; y < height; y += 8) for (let x = 0; x < width; x += 8) {
    let sumA = 0, sumB = 0, aa = 0, bb = 0, ab = 0, n = 0;
    for (let row = y; row < Math.min(height, y+8); row++) {
      for (let i = (row * width + x)*4, end = (row * width + Math.min(width, x+8))*4; i < end; i += 4) {
        if (a[i+3] !== b[i+3]) return false;
        const alpha = a[i+3] / 255;
        if (!alpha) continue;
        const dr = a[i]-b[i], dg = a[i+1]-b[i+1], db = a[i+2]-b[i+2];
        if (lossless && (dr || dg || db)) return false;
        error += (dr*dr + dg*dg + db*db) * alpha * alpha;
        samples += 3;
        const u = (.2126*a[i]+.7152*a[i+1]+.0722*a[i+2])*alpha;
        const v = (.2126*b[i]+.7152*b[i+1]+.0722*b[i+2])*alpha;
        sumA += u; sumB += v; aa += u*u; bb += v*v; ab += u*v; n++;
      }
    }
    if (!n) continue;
    const u = sumA/n, v = sumB/n;
    similarity += (2*u*v + 6.5025) * (2*(ab/n-u*v) + 58.5225) /
      ((u*u+v*v + 6.5025) * (aa/n+bb/n-u*u-v*v + 58.5225));
    blocks++;
  }
  return !error || (similarity/blocks >= .985 && 10*Math.log10(65025*samples/error) >= 35);
}

export async function smallerImage(input, onlyLossless) {
  const image = sharp(input, { limitInputPixels: 24_000_000 });
  const { format, width, height, orientation, pages, icc, depth, space } = await image.metadata();
  if (!['jpeg','png'].includes(format) || pages > 1 || (orientation && orientation !== 1)
      || width > 16383 || height > 16383 || depth !== 'uchar' || space !== 'srgb') return;
  let best, original;
  for (const lossless of [true, false]) {
    if (lossless && format !== 'png') continue;
    if (!lossless && (onlyLossless || best?.length < 80000)) break;
    const options = lossless ? { lossless, effort: 3 } :
      { quality: 94, effort: 3, alphaQuality: 100, smartSubsample: true };
    const data = await image.clone().keepIccProfile().webp(options).toBuffer();
    if (data.length >= (best ?? input).length * (lossless ? 1 : .98)) continue;
    const result = sharp(data);
    const meta = await result.metadata();
    if (meta.format !== 'webp' || meta.width !== width || meta.height !== height ||
        meta.pages > 1 || (icc && !icc.equals(meta.icc ?? Buffer.alloc(0)))) continue;
    original ??= await image.clone().ensureAlpha().raw().toBuffer();
    if (acceptable(original, await result.ensureAlpha().raw().toBuffer(), width, height, lossless)) best = data;
  }
  return best;
}

// Only the temporary pack and the in-memory runtime definition are modified.
export async function optimiseAssets(definition, resolve) {
  const plan = compressionPlan(definition);
  const totals = { images: 0, videos: 0, bytesSaved: 0, skippedErrors: 0 };
  for (const asset of definition.assets) {
    const job = plan.get(asset.id);
    if (!job) continue;
    const src = resolve(asset.path);
    const target = resolve(job.path);
    const input = await readFile(src);
    if (input.length !== asset.byteSize || hash(input) !== asset.sha256.toLowerCase()) {
      throw new Error('Runtime asset mismatch: ' + asset.id);
    }
    let data;
    if (job.type === 'image') {
      try {
        data = await smallerImage(input, job.lossless);
      } catch (e) {
        console.warn('Keeping original image', asset.id, e.message);
        totals.skippedErrors++;
      }
      if (!data) continue;
      await writeFile(target, data, { flags: 'wx' });
      totals.images++;
      asset.mediaType = 'image/webp';
    } else {
      const candidate = src + '.candidate.mp4';
      try {
        const { stdout } = await run(process.env.PYTHON || 'python', [videoTool, src, candidate],
          { windowsHide: true, timeout: 240000 });
        if (stdout.trim() !== 'verified') continue;
        data = await readFile(candidate);
        if (!data.length || data.length >= input.length * .98) continue;
        await rename(candidate, src);
        totals.videos++;
      } catch (e) {
        if (e.code === 'ENOENT' || e.stderr?.includes('ModuleNotFoundError')) throw e;
        console.warn('Keeping original video', asset.id, e.message);
        totals.skippedErrors++;
        continue;
      } finally {
        await rm(candidate, { force: true });
      }
    }
    totals.bytesSaved += input.length - data.length;
    Object.assign(asset, { path: job.path, sha256: hash(data), byteSize: data.length });
  }
  console.log('DLC compression', totals);
  return totals;
}
