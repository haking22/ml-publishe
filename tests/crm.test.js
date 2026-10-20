const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { isCrmListUrl, idsFromText, idsFromCrmApi, fullPhotoUrl, orderCrmPhotos, crmHostIn, readCrmImages } = require('../src/browser/crm');
const { photoCandidates } = require('../src/browser/publisher');

// A browser context stub: pages reports the open URLs; newPage returns a page that records what it was asked to do.
function fakeContext({ openUrls = ['https://www.mercadolibre.com.do/'], items = [], failOn = null } = {}) {
  const log = [];
  const open = openUrls.map(url => ({ url: () => url }));
  const visible = { waitFor: async () => { throw new Error('not visible'); }, click: async () => {} };
  const page = {
    url: () => 'about:blank',
    goto: async url => { log.push(['goto', url]); },
    getByText: () => ({ first: () => visible }),
    getByRole: () => ({ click: async () => { if (failOn === 'tab') throw new Error('Imágenes no encontrado'); log.push(['tab']); } }),
    waitForSelector: async () => {},
    $$eval: async () => items,
    close: async () => { log.push(['close']); }
  };
  // Like Chrome, pages() includes the tab newPage() opened until it is closed.
  let ours = false;
  page.close = async () => { log.push(['close']); ours = false; };
  return { log, pages: () => (ours ? [...open, page] : open), newPage: async () => { ours = true; return page; } };
}

describe('Reading the CRM Imágenes tab', () => {
  const cdn = name => `https://cdn.plusval.com.do/properties/${name}`;

  test('returns the cover first and closes its own tab', async () => {
    const ctx = fakeContext({ items: [{ src: cdn('a-1-thumb.webp'), favorite: false }, { src: cdn('b-2-thumb.webp'), favorite: true }] });
    assert.deepEqual(await readCrmImages(ctx, '50544'), [cdn('b-2-full.webp'), cdn('a-1-full.webp')]);
    assert.deepEqual(ctx.log.map(entry => entry[0]), ['goto', 'tab', 'close']);
  });

  test('opens the CRM subdomain the user already has open', async () => {
    const ctx = fakeContext({ openUrls: ['about:blank', 'https://crmv4.plusval.com.do/propiedades'] });
    await readCrmImages(ctx, '50544');
    assert.equal(ctx.log[0][1], 'https://crmv4.plusval.com.do/propiedades/50544');
  });

  test('falls back to crmv3 when no CRM tab is open', () => {
    assert.equal(crmHostIn(fakeContext({ openUrls: ['https://example.com'] })), 'crmv3.plusval.com.do');
  });

  test('a failure still closes the tab and reaches the caller', async () => {
    const ctx = fakeContext({ failOn: 'tab' });
    await assert.rejects(() => readCrmImages(ctx, '50544'), /Imágenes no encontrado/);
    assert.equal(ctx.log.at(-1)[0], 'close');
  });

  test('when it is the only tab, it is blanked instead of closed so Chrome stays open', async () => {
    const ctx = fakeContext({ openUrls: [], items: [{ src: cdn('a-1-thumb.webp'), favorite: false }] });
    await readCrmImages(ctx, '50544');
    assert.equal(ctx.log.some(entry => entry[0] === 'close'), false);
    assert.deepEqual(ctx.log.at(-1), ['goto', 'about:blank']);
  });

  test('a starred element that is not a photo does not take the cover', () => {
    const items = [
      { src: 'https://cdn.plusval.com.do/users/9053/avatar.jpg', favorite: true },
      { src: cdn('a-1-thumb.webp'), favorite: false },
      { src: cdn('b-2-thumb.webp'), favorite: true }
    ];
    assert.deepEqual(orderCrmPhotos(items), [cdn('b-2-full.webp'), cdn('a-1-full.webp')]);
  });

  test('a missing -full file falls back to the -thumb of the same photo', () => {
    assert.deepEqual(photoCandidates(cdn('a-1-full.webp')), [cdn('a-1-full.webp'), cdn('a-1-thumb.webp')]);
    assert.deepEqual(photoCandidates(cdn('a-1.jpg')), [cdn('a-1.jpg')]);
  });
});

describe('Photos from the CRM Imágenes tab', () => {
  const cdn = name => `https://cdn.plusval.com.do/properties/${name}`;

  test('a thumbnail becomes the full-size file', () => {
    assert.equal(fullPhotoUrl(cdn('7HKHeG-1791905390-thumb.webp')), cdn('7HKHeG-1791905390-full.webp'));
  });

  test('links from other hosts or folders are not photos', () => {
    assert.equal(fullPhotoUrl('https://cdn.plusval.com.do/users/9053/avatar.jpg'), null);
    assert.equal(fullPhotoUrl('https://evil.example.com/properties/a-thumb.webp'), null);
    assert.equal(fullPhotoUrl('no es un link'), null);
  });

  test('the cover goes first and the rest keep the CRM order', () => {
    const items = [
      { src: cdn('a-1-thumb.webp'), favorite: false },
      { src: cdn('b-2-thumb.webp'), favorite: false },
      { src: cdn('c-3-thumb.webp'), favorite: true }
    ];
    assert.deepEqual(orderCrmPhotos(items), [cdn('c-3-full.webp'), cdn('a-1-full.webp'), cdn('b-2-full.webp')]);
  });

  test('without a cover the CRM order is kept, and repeats and foreign photos are dropped', () => {
    const items = [
      { src: cdn('a-1-thumb.webp'), favorite: false },
      { src: cdn('a-1-thumb.webp'), favorite: false },
      { src: 'https://cdn.plusval.com.do/users/9053/avatar.jpg', favorite: false },
      { src: '', favorite: false }
    ];
    assert.deepEqual(orderCrmPhotos(items), [cdn('a-1-full.webp')]);
  });
});

describe('CRM listing links', () => {
  test('accepts the CRM property list on a crm subdomain', () => {
    assert.equal(isCrmListUrl('https://crmv3.plusval.com.do/propiedades'), true);
    assert.equal(isCrmListUrl('https://crmv3.plusval.com.do/propiedades/'), true);
  });

  test('rejects other plusval hosts and single property pages', () => {
    assert.equal(isCrmListUrl('https://plusval.com.do/propiedades'), false);
    assert.equal(isCrmListUrl('https://crmv3.plusval.com.do/propiedad/50485'), false);
    assert.equal(isCrmListUrl('https://evil.example.com/propiedades'), false);
    assert.equal(isCrmListUrl('no es un link'), false);
  });
});

describe('IDs from CRM listing text', () => {
  test('reads each ID: label in order', () => {
    const text = 'Piantini\nID: 50485\nMonaco X\n\nNaco\nID: 50483\n';
    assert.deepEqual(idsFromText(text), ['50485', '50483']);
  });

  test('returns nothing when the text has no IDs', () => {
    assert.deepEqual(idsFromText('Bienvenido a nuestro CRM'), []);
  });
});

describe('Reading the new IDs from the CRM API', () => {
  // A page stub whose evaluate answers like the CRM API: pages is the list of rows per API page.
  const apiPage = pages => {
    const asked = [];
    return {
      asked,
      evaluate: async (_fn, { pageNo }) => {
        asked.push(pageNo);
        const rows = pages[pageNo - 1];
        return rows ? { results: { data: rows.map(id => ({ id })), last_page: pages.length } } : null;
      }
    };
  };

  test('skips what is already published and stops once it has enough', async () => {
    const page = apiPage([[10, 9, 8, 7], [6, 5]]);
    assert.deepEqual(await idsFromCrmApi(page, 'token', 2, new Set(['9'])), ['10', '8']);
    assert.deepEqual(page.asked, [1], 'the second API page is not needed');
  });

  test('asks the next API page when the first one is not enough', async () => {
    const page = apiPage([[3, 2], [1, 0]]);
    assert.deepEqual(await idsFromCrmApi(page, 'token', 3, new Set(['2'])), ['3', '1', '0']);
    assert.deepEqual(page.asked, [1, 2]);
  });

  test('gives back what exists when the list ends before enough are found', async () => {
    assert.deepEqual(await idsFromCrmApi(apiPage([[2, 1]]), 'token', 5, new Set()), ['2', '1']);
  });

  test('returns null, so the page is scrolled instead, when the API cannot be used', async () => {
    assert.equal(await idsFromCrmApi(apiPage([[1]]), null, 1, new Set()), null, 'no token');
    assert.equal(await idsFromCrmApi(apiPage([[]]), 'token', 1, new Set()), null, 'empty first page');
    assert.equal(await idsFromCrmApi(apiPage([]), 'token', 1, new Set()), null, 'error answer');
    const broken = { evaluate: async () => { throw new Error('boom'); } };
    assert.equal(await idsFromCrmApi(broken, 'token', 1, new Set()), null, 'evaluate throws');
  });
});
