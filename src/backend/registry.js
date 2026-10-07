const fs = require('node:fs/promises');
const path = require('node:path');

const FILE = path.join(__dirname, '..', '..', 'data', 'inventory.json');

async function readAll() {
  try {
    return JSON.parse(await fs.readFile(FILE, 'utf8'));
  } catch {
    return {};
  }
}

async function getUserInventory(user) {
  const all = await readAll();
  return all[user] || {};
}

async function markPublished(property, mlUrl, user) {
  const all = await readAll();
  if (!all[user]) all[user] = {};
  all[user][property.id] = { title: property.title, sourceUrl: property.sourceUrl, mlUrl, publishedAt: new Date().toISOString() };
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(all, null, 2));
}

async function isPublishedByUser(propertyId, user) {
  const inventory = await getUserInventory(user);
  return Boolean(inventory[propertyId]);
}

// Only one Chrome automation can run at a time; two would fight over the same browser profile.
let busy = false;
async function exclusive(fn) {
  if (busy) throw new Error('Ya hay una publicación en curso. Espera a que termine.');
  busy = true;
  try {
    return await fn();
  } finally {
    busy = false;
  }
}

module.exports = { readAll, markPublished, exclusive, getUserInventory, isPublishedByUser };
