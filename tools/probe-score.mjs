import crypto from 'node:crypto';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const KEY = Buffer.from('383465913834659138346591', 'utf8');

function decodeEntities(value) {
  return String(value || '').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function saavnSongArtist(song) {
  return decodeEntities(String(song?.subtitle || '').split(' - ')[0] || '').trim();
}
function loose(value) {
  return String(value || '').toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}
function scoreSaavn(song, meta) {
  const title = loose(song?.title);
  const wanted = loose(meta.title);
  if (!title || !wanted) return { score: 0, why: 'empty' };
  const badVersion = /\b(karaoke|cover|tribute|instrumental|remix|mashup|8d|nightcore|sped up|slowed|reverb|lofi|lo fi)\b/;
  if (badVersion.test(title) && !badVersion.test(wanted)) return { score: 0, why: 'bad title' };
  if (/\b(karaoke|cover|tribute|instrumental|remix|mashup)\b/.test(loose(song?.subtitle)) && !badVersion.test(wanted)) return { score: 0, why: 'bad subtitle' };
  let score = 0;
  if (title === wanted) score += 45;
  else if (title.includes(wanted) || wanted.includes(title)) score += 32;
  else {
    const a = new Set(wanted.split(' '));
    const b = new Set(title.split(' '));
    let overlap = 0;
    for (const word of a) if (b.has(word)) overlap += 1;
    score += Math.round((30 * overlap) / Math.max(a.size, 1));
  }
  const saavnArtist = loose(saavnSongArtist(song));
  const wantedArtists = String(meta.artist || '').split(/[,&]|\bfeat\b|\bft\b/i).map(loose).filter(Boolean);
  let artistMatched = false;
  if (wantedArtists.length) {
    artistMatched = wantedArtists.some((name) => name && saavnArtist && (saavnArtist.includes(name) || name.includes(saavnArtist)));
    if (artistMatched) score += 30;
    else if (wantedArtists.some((name) => loose(song?.subtitle).includes(name))) score += 10;
    else score -= 22;
  }
  const dur = Number(song?.more_info?.duration || song?.duration || 0);
  if (meta.duration && dur) {
    const diff = Math.abs(dur - Number(meta.duration));
    if (diff <= 2) score += 25; else if (diff <= 6) score += 18; else if (diff <= 15) score += 8; else if (diff > 30) score -= 18;
  }
  if (song?.more_info?.['320kbps'] === 'true') score += 3;
  if (wantedArtists.length && !artistMatched) score = Math.min(score, 45);
  return { score, saavnArtist, dur, artistMatched };
}

async function search(q) {
  const url = new URL('https://www.jiosaavn.com/api.php');
  for (const [k, v] of Object.entries({ __call: 'search.getResults', q, _format: 'json', _marker: '0', api_version: '4', ctx: 'web6dot0', n: '12', p: '1' })) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { 'User-Agent': UA, Referer: 'https://www.jiosaavn.com/' }, signal: AbortSignal.timeout(15000) });
  const data = await res.json();
  return data?.results || [];
}

for (const query of ['Blinding Lights The Weeknd', 'Blinding Lights The Weeknd ', 'Blinding Lights']) {
  console.log('\nQUERY', JSON.stringify(query));
  const results = await search(query);
  console.log('results', results.length);
  for (const song of results) {
    const test = scoreSaavn(song, { title: 'Blinding Lights', artist: 'The Weeknd', duration: 200 });
    console.log(test.score, '|', song.title, '|', song.subtitle, '|', song.more_info?.duration, '| enc', Boolean(song.more_info?.encrypted_media_url), '|', test.why || '', '| artist=', test.saavnArtist);
  }
}
