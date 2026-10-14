// Los portales limitan el largo del título: el anuncio sale con 80 caracteres como máximo.
const MAX_TITLE = 80;

// Words that cannot end a title ("... en La" reads as cut off).
const DANGLING = new Set(['a', 'al', 'con', 'de', 'del', 'e', 'el', 'en', 'la', 'las', 'lo', 'los', 'o', 'para', 'por', 'sin', 'u', 'un', 'una', 'y']);

// Shortens a title to max characters at a word boundary, without leaving it hanging on a connector or punctuation.
function shortenTitle(title, max = MAX_TITLE) {
  const clean = String(title || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  let cut = clean.slice(0, max + 1);
  // Cut at the last space only when the next character starts a new word; otherwise the title ended exactly on a word.
  cut = /\s/.test(cut[max]) ? cut.slice(0, max) : cut.slice(0, cut.lastIndexOf(' ', max));
  const words = cut.split(' ');
  const bare = word => word.toLowerCase().replace(/[.,;:\-–]+$/, '');
  for (;;) {
    const last = words[words.length - 1];
    const before = words[words.length - 2];
    if (words.length > 1 && DANGLING.has(bare(last))) words.pop();
    // A lone number after a connector ("... con 3") is the start of a phrase that was cut off.
    else if (words.length > 2 && /^\d+$/.test(last) && DANGLING.has(bare(before))) words.splice(-2);
    else break;
  }
  return words.join(' ').replace(/[\s.,;:\-–]+$/, '');
}

module.exports = { shortenTitle, MAX_TITLE };
