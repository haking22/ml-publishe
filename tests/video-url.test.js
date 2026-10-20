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
    assert.equal(normalizeVideoUrl(' https://youtu.be/abc123 '), 'https://youtu.be/abc123');
    assert.equal(normalizeVideoUrl('https://my.matterport.com/show/?m=XyZ'), 'https://my.matterport.com/show/?m=XyZ');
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
