import express from 'express';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Innertube } from 'youtubei.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const REGION = String(process.env.REGION || 'PK').toUpperCase();
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const app = express();
app.disable('x-powered-by');

// The Android build serves the web app from the bundled assets and talks to
// this server on 127.0.0.1, so allow the local cross-origin requests.
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges, X-Audio-Source, X-Audio-Preview, X-Audio-Match');
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

/* ------------------------------------------------------------------ *
 * YouTube Music client
 * ------------------------------------------------------------------ */

let clientPromise = null;
function client() {
  if (!clientPromise) {
    clientPromise = Innertube.create({ lang: 'en', location: REGION, retrieve_player: true })
      .catch((err) => { clientPromise = null; throw err; });
  }
  return clientPromise;
}
async function music() {
  return (await client()).music;
}

const cache = new Map();
function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = Promise.resolve().then(fn);
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}

/* ------------------------------------------------------------------ *
 * Normalisation helpers
 * ------------------------------------------------------------------ */

function txt(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (typeof value.text === 'string') return value.text;
  if (Array.isArray(value.runs)) return value.runs.map((r) => r.text || '').join('');
  if (Array.isArray(value)) return value.map(txt).join('');
  return '';
}

function image(value) {
  const list = value?.contents || value?.thumbnails || value || [];
  if (!Array.isArray(list) || !list.length) return '';
  const best = [...list].sort((a, b) => (b.width || 0) - (a.width || 0))[0];
  return best?.url || '';
}

function cleanArtist(name) {
  return String(name || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .trim();
}

function kindOf(item) {
  const declared = String(item?.item_type || '').toLowerCase();
  if (['song', 'video', 'album', 'artist', 'playlist', 'ep', 'single'].includes(declared)) {
    return declared === 'ep' || declared === 'single' ? 'album' : declared;
  }
  const id = String(item?.id || '');
  if (id.startsWith('MPRE')) return 'album';
  if (id.startsWith('UC')) return 'artist';
  if (id.startsWith('PL') || id.startsWith('OLAK') || id.startsWith('RD') || id.startsWith('VL')) return 'playlist';
  return 'song';
}

function normItem(item) {
  if (!item) return null;
  if (!item.id && item.video_id) item = { ...item, id: item.video_id };
  if (!item.id) return null;
  const kind = kindOf(item);
  const artists = (item.artists || [])
    .map((a) => ({ name: cleanArtist(txt(a.name)), id: a.channel_id || a.id || '' }))
    .filter((a) => a.name);
  if (!artists.length && item.author?.name) {
    artists.push({ name: cleanArtist(txt(item.author.name)), id: item.author.id || item.author.channel_id || '' });
  }
  if (!artists.length && item.author?.name === undefined && item.uploader) {
    artists.push({ name: cleanArtist(txt(item.uploader)), id: '' });
  }

  const title = txt(item.title) || txt(item.name) || 'Untitled';
  const rawDuration = item.duration?.seconds ?? item.duration_seconds ?? 0;

  return {
    kind,
    id: item.id,
    title,
    name: title,
    artists,
    artistText: artists.map((a) => a.name).join(', ') || txt(item.author?.name) || '',
    album: item.album?.id ? { id: item.album.id, name: txt(item.album.name) } : null,
    duration: Number(rawDuration) || 0,
    durationText: txt(item.duration?.text) || '',
    thumbnail: image(item.thumbnail || item.thumbnails),
    subscribers: txt(item.subscribers?.text) || (typeof item.subscribers === 'string' ? item.subscribers : ''),
    itemCount: txt(item.item_count?.text) || txt(item.video_count?.text) || '',
    year: item.year || '',
    views: txt(item.views?.text) || '',
    description: txt(item.description),
  };
}

function walkItems(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => walkItems(n, out)); return out; }
  if (node.type === 'MusicResponsiveListItem' || node.type === 'MusicTwoRowItem' || node.type === 'PlaylistPanelVideo') {
    out.push(node);
    return out;
  }
  if (Array.isArray(node.contents)) walkItems(node.contents, out);
  if (Array.isArray(node.items)) walkItems(node.items, out);
  return out;
}

function uniqueItems(items) {
  const seen = new Set();
  return items.filter((item) => {
    if (!item || !item.id) return false;
    const key = `${item.kind}:${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function normTrack(item, index = 0) {
  const base = normItem(item);
  if (!base) return null;
  return { ...base, kind: 'song', index: index + 1 };
}

function fmtDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h} hr ${m} min` : `${m} min ${String(r).padStart(2, '0')} sec`;
}

function yearFrom(value) {
  const m = String(value || '').match(/\b(19|20)\d{2}\b/);
  return m ? m[0] : '';
}

/* ------------------------------------------------------------------ *
 * API routes
 * ------------------------------------------------------------------ */

const SEARCH_TYPES = { songs: 'song', albums: 'album', artists: 'artist', playlists: 'playlist', videos: 'video' };

app.get('/api/health', async (_req, res) => {
  try {
    await music();
    res.json({ ok: true, service: 'side-a', region: REGION, time: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({ ok: false, error: err.message });
  }
});

app.get('/api/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ query: q, type: 'songs', items: [] });
    const key = String(req.query.type || 'songs').toLowerCase();
    const type = SEARCH_TYPES[key] || 'song';
    const items = await cached(`search:${type}:${q.toLowerCase()}`, 3 * 60_000, async () => {
      const yt = await music();
      const result = await yt.search(q, { type });
      return uniqueItems(walkItems(result).map(normItem).filter(Boolean));
    });
    res.json({ query: q, type: key, items });
  } catch (err) { next(err); }
});

app.get('/api/suggestions', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ items: [] });
    const items = await cached(`suggest:${q.toLowerCase()}`, 60 * 60_000, async () => {
      const yt = await music();
      const result = await yt.getSearchSuggestions(q);
      const sections = Array.isArray(result) ? result : (result?.items || []);
      const list = sections.flatMap((section) => section?.contents || []);
      return list
        .map((entry) => txt(entry?.suggestion) || txt(entry))
        .filter(Boolean)
        .slice(0, 8);
    });
    res.json({ items });
  } catch (err) { next(err); }
});

app.get('/api/album/:id', async (req, res, next) => {
  try {
    const album = await cached(`album:${req.params.id}`, 10 * 60_000, async () => {
      const yt = await music();
      const a = await yt.getAlbum(req.params.id);
      const header = a.header || {};
      const tracks = (a.contents || [])
        .map((item, i) => normTrack(item, i))
        .filter(Boolean);
      const subtitle = txt(header.subtitle);
      const artistText = txt(header.strapline_text_one) || tracks[0]?.artistText || '';
      const totalSeconds = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
      return {
        kind: 'album',
        id: req.params.id,
        title: txt(header.title) || 'Untitled album',
        artistText,
        artists: tracks[0]?.artists || [],
        year: yearFrom(subtitle),
        subtitle,
        description: txt(header.description),
        thumbnail: image(header.thumbnail),
        trackCount: tracks.length,
        duration: totalSeconds,
        durationText: fmtDuration(totalSeconds),
        tracks,
      };
    });
    res.json(album);
  } catch (err) { next(err); }
});

app.get('/api/playlist/:id', async (req, res, next) => {
  try {
    const playlist = await cached(`playlist:${req.params.id}`, 10 * 60_000, async () => {
      const yt = await music();
      const p = await yt.getPlaylist(req.params.id);
      const header = p.header || {};
      const raw = p.items || p.contents || [];
      const tracks = raw.map((item, i) => normTrack(item, i)).filter(Boolean);
      const totalSeconds = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
      return {
        kind: 'playlist',
        id: req.params.id,
        title: txt(header.title) || txt(p.title) || 'Playlist',
        artistText: txt(header.subtitle) || txt(p.author?.name) || 'YouTube Music',
        description: txt(header.description) || txt(p.description),
        thumbnail: image(header.thumbnail) || image(tracks[0]?.thumbnail),
        trackCount: tracks.length,
        durationText: fmtDuration(totalSeconds),
        tracks,
      };
    });
    res.json(playlist);
  } catch (err) { next(err); }
});

app.get('/api/artist/:id', async (req, res, next) => {
  try {
    const artist = await cached(`artist:${req.params.id}`, 10 * 60_000, async () => {
      const yt = await music();
      const a = await yt.getArtist(req.params.id);
      const header = a.header || {};
      const topSongs = [];
      const shelves = [];

      for (const section of a.sections || []) {
        const items = walkItems(section).map(normItem).filter(Boolean);
        if (!items.length) continue;
        const title = txt(section.header?.title) || txt(section.title) || '';
        if (!topSongs.length && (section.type === 'MusicShelf' || /top songs/i.test(title))) {
          topSongs.push(...items.map((item, i) => ({ ...item, kind: 'song', index: i + 1 })));
        } else {
          shelves.push({ title: title || 'More', items: uniqueItems(items) });
        }
      }

      return {
        kind: 'artist',
        id: req.params.id,
        title: cleanArtist(txt(header.title)) || 'Artist',
        description: txt(header.description),
        subscribers: txt(header.subscribers?.text) || (typeof header.subscribers === 'string' ? header.subscribers : ''),
        thumbnail: image(header.thumbnail),
        topSongs,
        shelves,
      };
    });
    res.json(artist);
  } catch (err) { next(err); }
});

const HOME_EXTRAS = {
  PK: ['Coke Studio Pakistan', 'Pakistani indie', 'Bollywood romance', 'Punjabi hits'],
  IN: ['Bollywood hits', 'Indian indie', 'Punjabi hits', 'Romantic Hindi songs'],
  US: ['Top hits', 'New releases', 'Chill mix', 'R&B essentials'],
};

app.get('/api/home', async (_req, res, next) => {
  try {
    const home = await cached(`home:${REGION}`, 5 * 60_000, async () => {
      const yt = await music();
      const feed = await yt.getHomeFeed();
      const sections = (feed.sections || [])
        .map((section) => {
          const items = uniqueItems(walkItems(section).map(normItem).filter(Boolean));
          const title = txt(section.header?.title) || txt(section.title) || '';
          return { title, items };
        })
        .filter((s) => s.items.length);

      // Smaller storefronts (Pakistan, for one) expose only a couple of home
      // shelves, so top up with region-relevant searches instead of a thin page.
      if (sections.length < 4) {
        const queries = HOME_EXTRAS[REGION] || HOME_EXTRAS.US;
        const extras = await Promise.all(queries.map(async (query) => {
          try {
            const found = await cached(`home-extra:${REGION}:${query}`, 30 * 60_000, async () => {
              const result = await yt.search(query, { type: 'song' });
              return uniqueItems(walkItems(result).map(normItem).filter(Boolean)).slice(0, 10);
            });
            return { title: query, items: found };
          } catch {
            return null;
          }
        }));
        for (const extra of extras) {
          if (extra?.items?.length) sections.push(extra);
        }
      }

      return { sections };
    });
    res.json(home);
  } catch (err) { next(err); }
});

app.get('/api/upnext/:id', async (req, res, next) => {
  try {
    const items = await cached(`upnext:${req.params.id}`, 10 * 60_000, async () => {
      const yt = await music();
      const up = await yt.getUpNext(req.params.id);
      const raw = up.contents || up.items || up.related || [];
      return uniqueItems(walkItems(raw).map(normItem).filter(Boolean)).filter((i) => i.kind === 'song' || i.kind === 'video');
    });
    res.json({ items });
  } catch (err) { next(err); }
});

function cleanForLyrics(text) {
  return String(text || '')
    .replace(/\((?:feat|ft|with)\.?[^)]*\)/ig, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s*[-–]\s*(official|lyrics?|audio|video|visualizer|hd|hq).*$/ig, '')
    .replace(/\s+/g, ' ')
    .trim();
}

app.get('/api/lyrics/:id', async (req, res, next) => {
  try {
    const id = req.params.id;
    const title = String(req.query.title || '');
    const artist = String(req.query.artist || '');
    const duration = Number(req.query.duration || 0);

    const payload = await cached(`lyrics:${id}`, 60 * 60_000, async () => {
      let text = '';
      let synced = '';
      let source = '';

      // Prefer LRCLIB: it is fast and usually has time-coded lines, which
      // gives the app real karaoke-style highlighting. YouTube Music lyrics
      // are the plain-text fallback.
      if (title) {
        try {
          const url = new URL('https://lrclib.net/api/search');
          url.searchParams.set('track_name', cleanForLyrics(title));
          if (artist) url.searchParams.set('artist_name', cleanArtist(artist.split(',')[0]));
          const r = await fetch(url, { headers: { 'User-Agent': 'SideA/1.0 (music app)', Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
          if (r.ok) {
            const list = await r.json();
            const best = (Array.isArray(list) ? list : []).find((x) => x.syncedLyrics && (!duration || !x.duration || Math.abs(x.duration - duration) < 6))
              || (Array.isArray(list) ? list : []).find((x) => x.syncedLyrics)
              || (Array.isArray(list) ? list : [])[0];
            if (best?.plainLyrics || best?.syncedLyrics) {
              text = best.plainLyrics || best.syncedLyrics || '';
              synced = best.syncedLyrics || '';
              source = 'LRCLIB';
            }
          }
        } catch { /* lyrics are optional */ }
      }

      if (!text) {
        try {
          const yt = await music();
          const lyrics = await yt.getLyrics(id);
          text = txt(lyrics?.description) || txt(lyrics?.lyrics) || (typeof lyrics === 'string' ? lyrics : '');
          if (text) source = 'YouTube Music';
        } catch { /* no lyrics available */ }
      }

      return { text, synced, source, available: Boolean(text) };
    });
    res.json(payload);
  } catch (err) { next(err); }
});

/* ------------------------------------------------------------------ *
 * Audio proxy
 * ------------------------------------------------------------------ */

const audioUrls = new Map();
const AUDIO_TTL = 30 * 60_000;
let youtubeAudioBlockedUntil = 0;

/* ------------------------------------------------------------------ *
 * JioSaavn fallback
 *
 * YouTube sometimes refuses anonymous playback from a network
 * ("Sign in to confirm you're not a bot"). JioSaavn exposes full
 * 320 kbps streams, so we use it as a transparent fallback for audio
 * while keeping the richer YouTube Music catalogue for browsing.
 * ------------------------------------------------------------------ */

const SAAVN_KEY = Buffer.from('383465913834659138346591', 'utf8');
const SAAVN_HEADERS = {
  'User-Agent': UA,
  Accept: 'application/json, text/plain, */*',
  Referer: 'https://www.jiosaavn.com/',
  'Accept-Language': 'en-US,en;q=0.9',
};

function decodeEntities(value) {
  return String(value || '')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function decryptSaavn(encrypted) {
  const decipher = crypto.createDecipheriv('des-ede3-ecb', SAAVN_KEY, null);
  const raw = Buffer.concat([
    decipher.update(Buffer.from(encrypted, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  return raw.replace(/\0+$/g, '').trim();
}

function saavnSongArtist(song) {
  return decodeEntities(String(song?.subtitle || '').split(' - ')[0] || '').trim();
}

function loose(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function scoreSaavn(song, meta) {
  const title = loose(song?.title);
  const wanted = loose(meta.title);
  if (!title || !wanted) return 0;

  // Karaoke / cover / remix versions can share a title but are not the
  // song the listener asked for. Only allow them when the request
  // explicitly asks for that kind of version.
  const badVersion = /\b(karaoke|cover|tribute|instrumental|remix|mashup|8d|nightcore|sped up|slowed|reverb|lofi|lo fi)\b/;
  if (badVersion.test(title) && !badVersion.test(wanted)) return 0;
  const badSubtitle = /\b(karaoke|cover|tribute|instrumental|remix|mashup)\b/;
  if (badSubtitle.test(loose(song?.subtitle)) && !badVersion.test(wanted)) return 0;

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
  const wantedArtists = String(meta.artist || '')
    .split(/[,&]|\bfeat\b|\bft\b/i)
    .map(loose)
    .filter(Boolean);
  let artistMatched = false;
  if (wantedArtists.length) {
    artistMatched = wantedArtists.some((name) => name && saavnArtist && (saavnArtist.includes(name) || name.includes(saavnArtist)));
    if (artistMatched) score += 30;
    else if (wantedArtists.some((name) => loose(song?.subtitle).includes(name))) score += 10;
    else score -= 22;
  }

  const saavnDuration = Number(song?.more_info?.duration || song?.duration || 0);
  if (meta.duration && saavnDuration) {
    const diff = Math.abs(saavnDuration - Number(meta.duration));
    if (diff <= 2) score += 25;
    else if (diff <= 6) score += 18;
    else if (diff <= 15) score += 8;
    else if (diff > 30) score -= 18;
  }

  if (song?.more_info?.['320kbps'] === 'true') score += 3;
  if (wantedArtists.length && !artistMatched) score = Math.min(score, 45);
  return score;
}

async function saavnSearch(query) {
  const url = new URL('https://www.jiosaavn.com/api.php');
  url.searchParams.set('__call', 'search.getResults');
  url.searchParams.set('q', query);
  url.searchParams.set('_format', 'json');
  url.searchParams.set('_marker', '0');
  url.searchParams.set('api_version', '4');
  url.searchParams.set('ctx', 'web6dot0');
  url.searchParams.set('n', '12');
  url.searchParams.set('p', '1');

  const response = await fetch(url, {
    headers: SAAVN_HEADERS,
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`JioSaavn search failed (${response.status})`);
  const data = await response.json();
  return Array.isArray(data?.results) ? data.results : [];
}

async function resolveSaavnAudio(meta) {
  const cacheKey = `saavn:${loose(meta.title)}|${loose(meta.artist)}|${Number(meta.duration) || 0}`;
  const hit = audioUrls.get(cacheKey);
  if (hit && Date.now() - hit.at < AUDIO_TTL) return hit;

  if (!meta.title) throw new Error('No track metadata for JioSaavn lookup');

  const queries = [
    [meta.title, meta.artist].filter(Boolean).join(' '),
    [meta.title, String(meta.artist || '').split(',')[0]].filter(Boolean).join(' '),
  ].filter(Boolean);

  let best = null;
  let bestScore = 0;
  const seen = new Set();

  for (const query of queries) {
    let results = [];
    try { results = await saavnSearch(query); } catch { results = []; }
    for (const song of results) {
      if (!song?.more_info?.encrypted_media_url || seen.has(song.id)) continue;
      seen.add(song.id);
      const score = scoreSaavn(song, meta);
      if (score > bestScore) { best = song; bestScore = score; }
    }
    if (bestScore >= 60) break;
  }

  if (!best || bestScore < 60) throw new Error('No JioSaavn match');

  const decrypted = decryptSaavn(best.more_info.encrypted_media_url);
  const url = /_96\.mp4$/.test(decrypted)
    ? decrypted.replace(/_96\.mp4$/, best.more_info['320kbps'] === 'true' ? '_320.mp4' : '_160.mp4')
    : decrypted;

  const entry = {
    url,
    source: 'JioSaavn',
    at: Date.now(),
    match: {
      title: decodeEntities(best.title),
      artist: saavnSongArtist(best),
      album: decodeEntities(best.more_info?.album),
      id: best.id,
      score: bestScore,
    },
  };
  audioUrls.set(cacheKey, entry);
  return entry;
}

/* ------------------------------------------------------------------ *
 * Apple Music preview fallback
 *
 * JioSaavn licensing changes leave a few gaps. When a full stream is
 * not available anywhere, a 30-second Apple preview at least keeps the
 * record playing. The client sees X-Audio-Preview and labels it.
 * ------------------------------------------------------------------ */

const PREVIEW_VERSION = /\b(karaoke|cover|tribute|instrumental|remix|mashup|8d|nightcore|sped up|slowed|reverb|lofi|lo fi|live|acoustic|demo)\b/;

function scoreItunes(item, meta) {
  const title = loose(item?.trackName);
  const wanted = loose(meta.title);
  if (!title || !wanted) return 0;

  if (PREVIEW_VERSION.test(title) && !PREVIEW_VERSION.test(wanted)) return 0;
  if (PREVIEW_VERSION.test(loose(item?.collectionName)) && !PREVIEW_VERSION.test(wanted)) return 0;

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

  const artist = loose(item?.artistName);
  const wantedArtists = String(meta.artist || '')
    .split(/[,&]|\bfeat\b|\bft\b/i)
    .map(loose)
    .filter(Boolean);
  let artistMatched = false;
  if (wantedArtists.length) {
    artistMatched = wantedArtists.some((name) => name && artist && (artist.includes(name) || name.includes(artist)));
    if (artistMatched) score += 30;
    else if (wantedArtists.some((name) => artist.includes(name))) score += 12;
    else score -= 22;
  }

  const duration = Number(item?.trackTimeMillis) / 1000;
  if (meta.duration && duration) {
    const diff = Math.abs(duration - Number(meta.duration));
    if (diff <= 2) score += 25;
    else if (diff <= 6) score += 18;
    else if (diff <= 15) score += 8;
    else if (diff > 30) score -= 18;
  }

  if (wantedArtists.length && !artistMatched) score = Math.min(score, 45);
  return score;
}

async function resolveItunesAudio(meta) {
  const cacheKey = `itunes:${loose(meta.title)}|${loose(meta.artist)}|${Number(meta.duration) || 0}`;
  const hit = audioUrls.get(cacheKey);
  if (hit && Date.now() - hit.at < AUDIO_TTL) return hit;
  if (!meta.title) throw new Error('No track metadata for preview lookup');

  const term = [meta.title, meta.artist].filter(Boolean).join(' ');
  const regions = REGION === 'US' ? ['US'] : [REGION, 'US'];
  let best = null;
  let bestScore = 0;
  let lastStatus = 0;

  for (const country of regions) {
    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('term', term);
    url.searchParams.set('entity', 'song');
    url.searchParams.set('limit', '15');
    url.searchParams.set('country', country);

    let data = null;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      lastStatus = response.status;
      if (response.ok) data = await response.json();
    } catch { /* try the next store */ }

    for (const item of data?.results || []) {
      if (item?.kind !== 'song' || !item?.previewUrl) continue;
      const score = scoreItunes(item, meta);
      if (score > bestScore) { best = item; bestScore = score; }
    }
    if (bestScore >= 60) break;
  }

  if (!best || bestScore < 60) throw new Error(`No Apple preview match${lastStatus ? ` (${lastStatus})` : ''}`);

  const entry = {
    url: best.previewUrl,
    source: 'Apple Music preview',
    preview: true,
    at: Date.now(),
    match: {
      title: decodeEntities(best.trackName),
      artist: decodeEntities(best.artistName),
      album: decodeEntities(best.collectionName),
      id: String(best.trackId || ''),
      score: bestScore,
    },
  };
  audioUrls.set(cacheKey, entry);
  return entry;
}

async function resolveYoutubeAudio(id) {
  const hit = audioUrls.get(id);
  if (hit && Date.now() - hit.at < AUDIO_TTL) return hit;
  if (Date.now() < youtubeAudioBlockedUntil) throw new Error('YouTube audio temporarily unavailable');

  const yt = await client();
  let lastError = null;
  for (const clientType of ['IOS', 'ANDROID_VR', 'ANDROID']) {
    try {
      const info = await yt.getInfo(id, { client: clientType });
      if (info.playability_status?.status !== 'OK') {
        lastError = new Error(info.playability_status?.reason || `Playback blocked (${clientType})`);
        continue;
      }
      const format = info.chooseFormat({ type: 'audio', quality: 'best' });
      if (format?.url) {
        // Signed googlevideo URLs expire and are sometimes refused with 403.
        // Verify the stream before handing it to the browser so it falls
        // through to the preview instead of showing a silent format error.
        const check = await fetch(format.url, {
          headers: { 'User-Agent': UA, Range: 'bytes=0-1', 'Accept-Encoding': 'identity' },
          signal: AbortSignal.timeout(8_000),
        });
        let usable = check.ok || check.status === 206;
        try { await check.body?.cancel?.(); } catch { /* ignore */ }

        // Some networks only serve the first chunk of a googlevideo stream.
        // Confirm the tail is reachable too, otherwise seeking (and playback
        // past the first minute) would break mid-track.
        const total = Number(format.content_length) || 0;
        if (usable && total > 1_500_000) {
          const tail = total - 2;
          const tailCheck = await fetch(format.url, {
            headers: { 'User-Agent': UA, Range: `bytes=${tail}-${tail + 1}`, 'Accept-Encoding': 'identity' },
            signal: AbortSignal.timeout(8_000),
          }).catch(() => null);
          usable = Boolean(tailCheck && (tailCheck.ok || tailCheck.status === 206));
          try { await tailCheck?.body?.cancel?.(); } catch { /* ignore */ }
        }

        if (usable) {
          const entry = { url: format.url, source: 'YouTube Music', at: Date.now() };
          audioUrls.set(id, entry);
          return entry;
        }
        lastError = new Error('YouTube stream could not be read end to end');
        continue;
      }
      lastError = new Error(`No audio URL from client ${clientType}`);
    } catch (err) {
      lastError = err;
    }
  }
  youtubeAudioBlockedUntil = Date.now() + 10 * 60_000;
  throw lastError || new Error('No YouTube audio stream available');
}

async function resolveAudio(id, meta) {
  // JioSaavn answers quickly with full 320 kbps streams and matches well on
  // title/artist/duration. YouTube stays available as an opt-in provider
  // (AUDIO_SOURCE=youtube) for networks where it is not bot-blocked.
  const preferred = String(process.env.AUDIO_SOURCE || 'saavn').toLowerCase();
  const attempts = preferred === 'youtube'
    ? [() => resolveYoutubeAudio(id), () => resolveSaavnAudio(meta), () => resolveItunesAudio(meta)]
    : [() => resolveSaavnAudio(meta), () => resolveYoutubeAudio(id), () => resolveItunesAudio(meta)];

  let lastError = null;
  for (const attempt of attempts) {
    try { return await attempt(); } catch (err) { lastError = err; }
  }
  throw lastError || new Error('No audio stream available');
}

function forgetAudio(id, meta) {
  audioUrls.delete(id);
  audioUrls.delete(`saavn:${loose(meta.title)}|${loose(meta.artist)}|${Number(meta.duration) || 0}`);
  audioUrls.delete(`itunes:${loose(meta.title)}|${loose(meta.artist)}|${Number(meta.duration) || 0}`);
}

app.get('/api/audio/:id', async (req, res) => {
  const id = String(req.params.id || '');
  if (!/^[\w-]{6,20}$/.test(id)) return res.status(400).end();

  const meta = {
    title: decodeEntities(String(req.query.title || '')).trim(),
    artist: decodeEntities(String(req.query.artist || '')).trim(),
    duration: Number(req.query.duration) || 0,
  };

  try {
    let entry = await resolveAudio(id, meta);
    const upstreamHeaders = { 'User-Agent': UA, Accept: '*/*', 'Accept-Encoding': 'identity' };
    if (req.headers.range) {
      // Some CDNs (notably googlevideo) reject open-ended ranges such as
      // "bytes=0-" and cap a single response around 1 MB. Bound the request
      // to a 1 MB window; the browser will ask for the next window as
      // playback continues.
      const match = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range));
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Number(match[2]) : start + 1024 * 1024 - 1;
        upstreamHeaders.Range = `bytes=${start}-${end}`;
      } else {
        upstreamHeaders.Range = req.headers.range;
      }
    }

    let upstream = await fetch(entry.url, { headers: upstreamHeaders });
    if ([403, 410].includes(upstream.status)) {
      forgetAudio(id, meta);
      entry = await resolveAudio(id, meta);
      upstream = await fetch(entry.url, { headers: upstreamHeaders });
    }
    if (!upstream.ok && upstream.status !== 206) {
      return res.status(502).json({ error: `Upstream audio error ${upstream.status}` });
    }

    res.status(upstream.status);
    res.setHeader('X-Audio-Source', entry.source || 'unknown');
    if (entry.preview) res.setHeader('X-Audio-Preview', '1');
    if (entry.match) {
      res.setHeader('X-Audio-Match', encodeURIComponent(`${entry.match.title} — ${entry.match.artist}`));
    }
    for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    // iTunes serves AAC-in-MP4 as audio/x-m4p, which Chrome refuses to play.
    // The bytes are a normal MP4 container, so advertise the standard type.
    if (entry.preview) res.setHeader('Content-Type', 'audio/mp4');
    res.setHeader('Cache-Control', 'no-store');

    if (!upstream.body) return res.end();
    const stream = Readable.fromWeb(upstream.body);
    stream.on('error', () => res.destroy());
    req.on('close', () => stream.destroy());
    stream.pipe(res);
  } catch (err) {
    console.error('[audio]', id, err.message);
    if (!res.headersSent) {
      res.status(502).json({
        error: 'Could not load audio for this track.',
        detail: err.message,
      });
    } else {
      res.destroy();
    }
  }
});

/* ------------------------------------------------------------------ *
 * Static app
 * ------------------------------------------------------------------ */

app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: '1h',
  setHeaders(res, filePath) {
    /* The shell has fixed filenames, so always revalidate it: otherwise a
       fresh install can keep an hour-old stylesheet or script after an
       update. Images and icons can stay cached. */
    if (/\.(?:html|css|js|webmanifest)$/.test(filePath) || filePath.endsWith('sw.js')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, _req, res, _next) => {
  console.error('[api]', err?.message || err);
  if (res.headersSent) return res.end();
  res.status(500).json({ error: 'YouTube Music did not answer. Please try again in a moment.' });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`\n  Side A is running at http://localhost:${PORT}\n`);
});
server.on('error', (err) => {
  console.error(`[server] ${err.message}`);
  process.exitCode = 1;
});
