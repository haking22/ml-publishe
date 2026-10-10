const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { compressPhoto, MAX_PHOTO_SIDE } = require('../src/browser/publisher');

// A large, noisy photo so the difference in size is real.
async function bigPhoto(width = 4000, height = 3000) {
  const noise = Buffer.alloc(width * height * 3);
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 73) % 256;
  return sharp(noise, { raw: { width, height, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
}

describe('Photo compression before upload', () => {
  test('resizes the long side down to the photo limit', async () => {
    const out = await compressPhoto(await bigPhoto());
    const meta = await sharp(out).metadata();
    assert.equal(Math.max(meta.width, meta.height), MAX_PHOTO_SIDE);
    assert.equal(meta.format, 'jpeg');
  });

  test('makes the file much smaller than the original', async () => {
    const original = await bigPhoto();
    const out = await compressPhoto(original);
    assert.ok(out.length < original.length / 3, `expected under a third: ${out.length} vs ${original.length}`);
  });

  test('keeps a small photo at its size instead of enlarging it', async () => {
    const small = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#888' } }).jpeg().toBuffer();
    const meta = await sharp(await compressPhoto(small)).metadata();
    assert.equal(meta.width, 400);
    assert.equal(meta.height, 300);
  });

  test('returns the original bytes when the file cannot be read as an image', async () => {
    const garbage = Buffer.from('esto no es una imagen');
    assert.equal(await compressPhoto(garbage), garbage);
  });
});
