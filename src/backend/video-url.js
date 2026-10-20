// The profile's video link goes into every listing: Mercado Libre accepts a YouTube link or a Matterport tour.
const VIDEO_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'matterport.com', 'www.matterport.com', 'my.matterport.com'];

const MAX_LENGTH = 120;

// Returns the link ready to store ('' when left empty), or null when it is not a YouTube/Matterport https link.
function normalizeVideoUrl(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !VIDEO_HOSTS.includes(url.hostname.toLowerCase())) return null;
  // The Video field of Mercado Libre takes at most 120 characters.
  return url.toString().length <= MAX_LENGTH ? url.toString() : null;
}

module.exports = { normalizeVideoUrl };
