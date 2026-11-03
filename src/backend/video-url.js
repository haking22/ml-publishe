// The profile's video link goes into every listing: Mercado Libre accepts a YouTube link or a Matterport tour.
const YOUTUBE_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'];
const VIDEO_HOSTS = [...YOUTUBE_HOSTS, 'matterport.com', 'www.matterport.com', 'my.matterport.com'];

const MAX_LENGTH = 120;

// Mercado Libre only attaches a YouTube video given as youtube.com/watch?v=<id>: a Shorts or youtu.be link
// is accepted by the form but the listing goes up without video. Links without a video id are left as they are.
function youtubeWatchUrl(url) {
  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.includes(host)) return url.toString();
  const id = host === 'youtu.be'
    ? url.pathname.split('/')[1]
    : url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1] || url.searchParams.get('v');
  return id ? `https://www.youtube.com/watch?v=${encodeURIComponent(id)}` : url.toString();
}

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
  const link = youtubeWatchUrl(url);
  // The Video field of Mercado Libre takes at most 120 characters.
  return link.length <= MAX_LENGTH ? link : null;
}

module.exports = { normalizeVideoUrl };
