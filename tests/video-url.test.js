const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeVideoUrl } = require('../src/backend/video-url');

describe('Profile video link', () => {
  test('empty stays empty', () => {
    assert.equal(normalizeVideoUrl(''), '');
    assert.equal(normalizeVideoUrl('   '), '');
    assert.equal(normalizeVideoUrl(undefined), '');
  });

  test('accepts YouTube and Matterport https links', () => {
    assert.equal(normalizeVideoUrl('https://www.youtube.com/watch?v=abc123'), 'https://www.youtube.com/watch?v=abc123');
    assert.equal(normalizeVideoUrl('https://my.matterport.com/show/?m=XyZ'), 'https://my.matterport.com/show/?m=XyZ');
  });

  test('turns Shorts, youtu.be and other YouTube forms into the watch?v= link Mercado Libre attaches', () => {
    const watch = 'https://www.youtube.com/watch?v=3MSz4TWTH7Y';
    assert.equal(normalizeVideoUrl('https://www.youtube.com/shorts/3MSz4TWTH7Y'), watch);
    assert.equal(normalizeVideoUrl('https://youtube.com/shorts/3MSz4TWTH7Y?feature=share'), watch);
    assert.equal(normalizeVideoUrl(' https://youtu.be/3MSz4TWTH7Y?si=abc '), watch);
    assert.equal(normalizeVideoUrl('https://m.youtube.com/watch?v=3MSz4TWTH7Y&t=30s'), watch);
    assert.equal(normalizeVideoUrl('https://www.youtube.com/live/3MSz4TWTH7Y'), watch);
    assert.equal(normalizeVideoUrl('https://www.youtube.com/embed/3MSz4TWTH7Y'), watch);
  });

  test('keeps a YouTube link without a video id as it is', () => {
    assert.equal(normalizeVideoUrl('https://www.youtube.com/@plusval'), 'https://www.youtube.com/@plusval');
  });

  test('rejects other sites, plain http and text that is not a link', () => {
    assert.equal(normalizeVideoUrl('https://example.com/video.mp4'), null);
    assert.equal(normalizeVideoUrl('http://www.youtube.com/watch?v=abc123'), null);
    assert.equal(normalizeVideoUrl('mi video'), null);
    assert.equal(normalizeVideoUrl('https://youtube.com.evil.com/watch?v=1'), null);
  });

  test('rejects links longer than the 120 characters Mercado Libre accepts', () => {
    assert.equal(normalizeVideoUrl(`https://www.youtube.com/watch?v=${'a'.repeat(100)}`), null);
    assert.equal(normalizeVideoUrl(`https://www.youtube.com/watch?v=${'a'.repeat(60)}`) === null, false);
  });
});
