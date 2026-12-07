/* Side A — local library: likes, records, local playlists, recent history. */

const KEY = 'sidea.library.v1';

function blank() {
  return {
    songs: {},
    albums: {},
    artists: {},
    playlists: [],
    tracks: {},
    recent: [],
    searches: [],
    settings: { theme: null, volume: 0.8 },
  };
}

function load() {
  const base = blank();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw);
    return {
      ...base,
      ...saved,
      songs: saved.songs || {},
      albums: saved.albums || {},
      artists: saved.artists || {},
      playlists: Array.isArray(saved.playlists) ? saved.playlists : [],
      tracks: saved.tracks || {},
      recent: Array.isArray(saved.recent) ? saved.recent : [],
      searches: Array.isArray(saved.searches) ? saved.searches : [],
      settings: { ...base.settings, ...(saved.settings || {}) },
    };
  } catch {
    return base;
  }
}

const state = load();
const listeners = new Set();
let saveTimer = null;

function save() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage might be full or blocked — the app still works this session */
    }
  }, 60);
}

function emit() {
  for (const listener of listeners) listener(state);
}

export function slimTrack(track) {
  if (!track?.id) return null;
  return {
    kind: 'song',
    id: track.id,
    title: track.title || track.name || 'Untitled',
    artistText: track.artistText || (track.artists || []).map((artist) => artist.name).filter(Boolean).join(', '),
    artists: (track.artists || []).map((artist) => ({ name: artist.name, id: artist.id || '' })).filter((artist) => artist.name),
    album: track.album ? { id: track.album.id, name: track.album.name } : null,
    duration: Number(track.duration) || 0,
    durationText: track.durationText || '',
    thumbnail: track.thumbnail || '',
  };
}

export const store = {
  state,

  on(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  isSongLiked(id) { return Boolean(state.songs[id]); },
  isAlbumLiked(id) { return Boolean(state.albums[id]); },
  isArtistLiked(id) { return Boolean(state.artists[id]); },

  likedSongs() {
    return Object.values(state.songs).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  },

  likedAlbums() {
    return Object.values(state.albums).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  },

  likedArtists() {
    return Object.values(state.artists).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  },

  toggleSong(track) {
    const slim = slimTrack(track);
    if (!slim) return false;
    if (state.songs[slim.id]) {
      delete state.songs[slim.id];
    } else {
      state.songs[slim.id] = { ...slim, addedAt: Date.now() };
      state.tracks[slim.id] = slim;
      state.recent = [{ ...slim }, ...state.recent.filter((entry) => entry.id !== slim.id)].slice(0, 24);
    }
    save();
    emit();
    return Boolean(state.songs[slim.id]);
  },

  toggleAlbum(album) {
    if (!album?.id) return false;
    const id = album.id;
    if (state.albums[id]) {
      delete state.albums[id];
    } else {
      state.albums[id] = {
        kind: 'album',
        id,
        title: album.title || album.name || 'Untitled album',
        artistText: album.artistText || '',
        year: album.year || '',
        thumbnail: album.thumbnail || '',
        trackCount: album.trackCount || (album.tracks || []).length || 0,
        durationText: album.durationText || '',
        addedAt: Date.now(),
      };
    }
    save();
    emit();
    return Boolean(state.albums[id]);
  },

  toggleArtist(artist) {
    if (!artist?.id) return false;
    const id = artist.id;
    if (state.artists[id]) {
      delete state.artists[id];
    } else {
      state.artists[id] = {
        kind: 'artist',
        id,
        title: artist.title || artist.name || 'Artist',
        subscribers: artist.subscribers || '',
        thumbnail: artist.thumbnail || '',
        addedAt: Date.now(),
      };
    }
    save();
    emit();
    return Boolean(state.artists[id]);
  },

  remember(track) {
    const slim = slimTrack(track);
    if (!slim) return;
    state.tracks[slim.id] = slim;
    state.recent = [{ ...slim }, ...state.recent.filter((entry) => entry.id !== slim.id)].slice(0, 24);
    save();
  },

  rememberSearch(query) {
    const value = String(query || '').trim();
    if (!value) return;
    state.searches = [value, ...state.searches.filter((entry) => entry.toLowerCase() !== value.toLowerCase())].slice(0, 8);
    save();
  },

  createPlaylist(name) {
    const title = String(name || '').trim() || 'Untitled record';
    const playlist = {
      id: `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: title,
      trackIds: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    state.playlists.unshift(playlist);
    save();
    emit();
    return playlist;
  },

  getPlaylist(id) {
    return state.playlists.find((playlist) => playlist.id === id) || null;
  },

  deletePlaylist(id) {
    state.playlists = state.playlists.filter((playlist) => playlist.id !== id);
    save();
    emit();
  },

  renamePlaylist(id, name) {
    const playlist = state.playlists.find((entry) => entry.id === id);
    if (!playlist) return;
    playlist.name = String(name || '').trim() || playlist.name;
    playlist.updatedAt = Date.now();
    save();
    emit();
  },

  addToPlaylist(id, track) {
    const playlist = state.playlists.find((entry) => entry.id === id);
    const slim = slimTrack(track);
    if (!playlist || !slim) return false;
    state.tracks[slim.id] = slim;
    if (!playlist.trackIds.includes(slim.id)) {
      playlist.trackIds.push(slim.id);
      playlist.updatedAt = Date.now();
      save();
      emit();
      return true;
    }
    return false;
  },

  removeFromPlaylist(id, trackId) {
    const playlist = state.playlists.find((entry) => entry.id === id);
    if (!playlist) return;
    playlist.trackIds = playlist.trackIds.filter((entry) => entry !== trackId);
    playlist.updatedAt = Date.now();
    save();
    emit();
  },

  playlistTracks(playlist) {
    if (!playlist) return [];
    return playlist.trackIds
      .map((id) => state.tracks[id] || state.songs[id])
      .filter(Boolean);
  },

  setSetting(key, value) {
    state.settings[key] = value;
    save();
    emit();
  },
};
