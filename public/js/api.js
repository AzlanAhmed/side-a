/* Side A — API client and small formatting helpers. */

// The Android build serves the UI from bundled assets and runs the music
// engine on localhost, so it points requests at that engine instead of the
// page origin. The browser build leaves this empty and uses relative URLs.
const API_BASE = String(globalThis.__SIDEA_API_BASE__ || '').replace(/\/+$/, '');

function endpoint(path) {
  return `${API_BASE}${path}`;
}

let engineReady = null;
function waitForEngine() {
  if (!API_BASE) return Promise.resolve();
  if (!engineReady) {
    engineReady = (async () => {
      const deadline = Date.now() + 90_000;
      while (Date.now() < deadline) {
        try {
          const response = await fetch(`${API_BASE}/api/health`, {
            cache: 'no-store',
            signal: AbortSignal.timeout(4_000),
          });
          if (response.ok) return;
        } catch { /* engine still booting */ }
        await new Promise((resolve) => setTimeout(resolve, 700));
      }
      throw new Error('The music engine did not start. Reopen Side A to try again.');
    })();
    engineReady.catch(() => { engineReady = null; });
  }
  return engineReady;
}

async function get(path, options = {}) {
  await waitForEngine();
  const response = await fetch(endpoint(path), {
    headers: { Accept: 'application/json' },
    signal: options.signal,
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

export const api = {
  home: () => get('/api/home'),
  search: (q, type = 'songs') => get(`/api/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(type)}`),
  suggestions: (q, signal) => get(`/api/suggestions?q=${encodeURIComponent(q)}`, { signal }),
  album: (id) => get(`/api/album/${encodeURIComponent(id)}`),
  artist: (id) => get(`/api/artist/${encodeURIComponent(id)}`),
  playlist: (id) => get(`/api/playlist/${encodeURIComponent(id)}`),
  upnext: (id) => get(`/api/upnext/${encodeURIComponent(id)}`),
  lyrics: (track) => {
    const params = new URLSearchParams();
    if (track.title) params.set('title', track.title);
    if (track.artistText) params.set('artist', track.artistText);
    else if (track.artists?.length) params.set('artist', track.artists.map((a) => a.name).join(', '));
    if (track.duration) params.set('duration', String(track.duration));
    return get(`/api/lyrics/${encodeURIComponent(track.id)}?${params.toString()}`);
  },
};

export function audioUrl(track) {
  const params = new URLSearchParams();
  if (track.title) params.set('title', track.title);
  const artist = track.artistText || (track.artists || []).map((a) => a.name).join(', ');
  if (artist) params.set('artist', artist);
  if (track.duration) params.set('duration', String(track.duration));
  return endpoint(`/api/audio/${encodeURIComponent(track.id)}?${params.toString()}`);
}

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[character]));
}

export function fmtTime(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const rest = value % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}` : `${minutes}:${String(rest).padStart(2, '0')}`;
}

export function fmtLong(seconds) {
  const value = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(value / 3600);
  const minutes = Math.round((value % 3600) / 60);
  if (hours) return `${hours} hr ${minutes} min`;
  return `${minutes} min`;
}

export function artistLine(track) {
  return track?.artistText || (track?.artists || []).map((artist) => artist.name).filter(Boolean).join(', ') || 'Unknown artist';
}

export function tint(value) {
  let hash = 0;
  const text = String(value || 'side a');
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) % 100000;
  }
  const palettes = [
    ['#7c3a2a', '#241b17'],
    ['#3f5240', '#171d16'],
    ['#8a6a2f', '#241d12'],
    ['#3c4a63', '#161a22'],
    ['#6d3c52', '#221419'],
    ['#37575a', '#142022'],
  ];
  return palettes[hash % palettes.length];
}

export function initials(value) {
  return String(value || 'Side A')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
}

export function artHtml(item, { round = false } = {}) {
  const source = item?.thumbnail || item?.thumbnailUrl || '';
  if (source) {
    return `<img src="${esc(source)}" alt="" loading="lazy" decoding="async">`;
  }
  const [a, b] = tint(item?.title || item?.name || item?.id);
  return `<div class="sleeve-fallback" style="--tone-a:${a};--tone-b:${b}">${esc(initials(item?.title || item?.name || 'Side A'))}</div>`;
}

export function itemTitle(item) {
  return item?.title || item?.name || 'Untitled';
}

export function itemSub(item) {
  if (item?.kind === 'artist') return item.subscribers || 'Artist';
  if (item?.kind === 'album') return [item.artistText, item.year].filter(Boolean).join(' · ') || 'Album';
  if (item?.kind === 'playlist') return item.artistText || 'Playlist';
  return artistLine(item);
}
