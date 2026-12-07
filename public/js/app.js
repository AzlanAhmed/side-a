/* Side A — application shell, views and interactions. */

import {
  api, esc, fmtTime, fmtLong, artistLine, artHtml, tint, initials, itemTitle, itemSub,
} from './api.js';
import { store, slimTrack } from './store.js';
import { Player } from './player.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const viewEl = $('#view');
const searchInput = $('#search-input');
const suggestionsEl = $('#suggestions');
const modalRoot = $('#modal-root');
const toastsEl = $('#toasts');
const playerEl = $('#player');
const nowEl = $('#now-playing');
const player = new Player($('#audio'));

const PLAYER_KEY = 'sidea.player.v1';
const SEARCH_TYPES = ['songs', 'albums', 'artists', 'playlists'];
const APP_VERSION = String(globalThis.__SIDEA_APP_VERSION__ || '1.0.0');
const UPDATE_REPO = String(globalThis.__SIDEA_UPDATE_REPO__ || 'AzlanAhmed/side-a');
const IS_NATIVE_APP = Boolean(globalThis.__SIDEA_NATIVE_APP__ || globalThis.Capacitor?.isNativePlatform?.());

const app = {
  route: { name: 'home', parts: [], query: new URLSearchParams() },
  lists: {},
  source: null,
  entity: null,
  title: 'Side A',
  renderToken: 0,
  listCounter: 0,
  lyrics: { id: null, loading: false, data: null },
  lyricsCache: new Map(),
  npTab: 'queue',
  activeLyric: -1,
  radioFor: null,
  radioLoading: false,
  suggestionIndex: -1,
  suggestions: [],
  suggestionController: null,
  lastSave: 0,
  failedTracks: new Set(),
  previewNotified: new Set(),
};

/* -------------------------------------------------------------------------- */
/* Theme & chrome                                                             */
/* -------------------------------------------------------------------------- */

function applyTheme(theme) {
  const resolved = theme === 'night' ? 'night' : 'paper';
  document.documentElement.dataset.theme = resolved;
  $('#theme-label').textContent = resolved === 'night' ? 'Day side' : 'Night side';
  const icon = resolved === 'night' ? '#i-sun' : '#i-moon';
  $('#theme-icon use')?.setAttribute('href', icon);
  $('#top-theme use')?.setAttribute('href', icon);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'night' ? '#08080b' : '#f2ede7');
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'night' ? 'paper' : 'night';
  applyTheme(next);
  store.setSetting('theme', next);
}

function renderRail() {
  const playlists = store.state.playlists.slice(0, 8);
  const rail = $('#rail-playlists');
  if (!rail) return;
  rail.innerHTML = playlists.length
    ? playlists.map((playlist) => `
        <a href="#/local/${esc(playlist.id)}">
          <span class="dot"></span>
          <span class="ellipsis">${esc(playlist.name)}</span>
        </a>`).join('')
    : '<div class="empty">Records you make will live here.</div>';
}

function updateNav(route) {
  const active = route.name === 'home' ? 'home'
    : route.name === 'search' ? 'search'
      : route.name === 'liked' ? 'liked'
        : ['library', 'local'].includes(route.name) ? 'library'
          : '';
  $$('[data-nav]').forEach((link) => {
    link.classList.toggle('active', link.dataset.nav === active);
  });
  $$('#go-back, #go-forward').forEach((button) => { button.disabled = false; });
  $('#go-back').disabled = history.length <= 1;
}

function updateDocumentTitle() {
  document.title = app.title ? `${app.title} — Side A` : 'Side A — music, liner notes and all';
}

/* -------------------------------------------------------------------------- */
/* Toasts & modals                                                            */
/* -------------------------------------------------------------------------- */

function toast(message, kind = 'info') {
  if (!message) return;
  const el = document.createElement('div');
  el.className = 'toast';
  const icon = kind === 'error' ? 'i-x' : kind === 'like' ? 'i-heart' : 'i-check';
  el.innerHTML = `<svg class="icon"><use href="#${icon}"/></svg><span>${esc(message)}</span>`;
  toastsEl.appendChild(el);
  while (toastsEl.children.length > 3) toastsEl.firstElementChild.remove();
  window.setTimeout(() => {
    el.classList.add('out');
    window.setTimeout(() => el.remove(), 260);
  }, 3200);
}

function closeModal() {
  modalRoot.innerHTML = '';
  document.body.style.overflow = nowEl.hidden ? '' : 'hidden';
}

function openModal(html) {
  modalRoot.innerHTML = `<div class="modal-backdrop"><div class="modal">${html}</div></div>`;
  const backdrop = modalRoot.firstElementChild;
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) closeModal();
  });
  return backdrop.querySelector('.modal');
}

function promptName({ title, hint, value = '', confirm = 'Save', onConfirm }) {
  const modal = openModal(`
    <h3>${esc(title)}</h3>
    <p>${esc(hint || '')}</p>
    <input type="text" id="modal-name" maxlength="60" value="${esc(value)}" autocomplete="off">
    <div class="modal-actions">
      <button type="button" class="btn btn-ghost" id="modal-cancel">Cancel</button>
      <button type="button" class="btn btn-primary" id="modal-ok">${esc(confirm)}</button>
    </div>`);
  const input = $('#modal-name', modal);
  const submit = () => {
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    closeModal();
    onConfirm(name);
  };
  $('#modal-ok', modal).addEventListener('click', submit);
  $('#modal-cancel', modal).addEventListener('click', closeModal);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); submit(); }
    if (event.key === 'Escape') closeModal();
  });
  input.focus();
  input.select();
}

function confirmAction({ title, hint, confirm = 'Delete', onConfirm }) {
  const modal = openModal(`
    <h3>${esc(title)}</h3>
    <p>${esc(hint || '')}</p>
    <div class="modal-actions">
      <button type="button" class="btn btn-ghost" id="modal-cancel">Keep it</button>
      <button type="button" class="btn btn-primary" id="modal-ok">${esc(confirm)}</button>
    </div>`);
  $('#modal-ok', modal).addEventListener('click', () => { closeModal(); onConfirm(); });
  $('#modal-cancel', modal).addEventListener('click', closeModal);
}

function openPlaylistPicker(track) {
  const playlists = store.state.playlists;
  const modal = openModal(`
    <h3>Add to a record</h3>
    <p>Keep “${esc(track.title)}” in one of your local playlists.</p>
    <div class="modal-list">
      ${playlists.length ? playlists.map((playlist) => `
        <button type="button" data-pl-id="${esc(playlist.id)}">
          <span class="cover">${playlist.trackIds.length ? artHtml(store.state.tracks[playlist.trackIds[0]] || {}) : ''}</span>
          <span><strong>${esc(playlist.name)}</strong><small>${playlist.trackIds.length} song${playlist.trackIds.length === 1 ? '' : 's'}</small></span>
        </button>`).join('') : '<div class="empty" style="min-height:120px;border:0"><p>No local playlists yet.</p></div>'}
    </div>
    <div class="modal-actions">
      <button type="button" class="btn btn-ghost" id="modal-new">New record</button>
      <button type="button" class="btn btn-primary" id="modal-cancel">Done</button>
    </div>`);

  $$('[data-pl-id]', modal).forEach((button) => {
    button.addEventListener('click', () => {
      const added = store.addToPlaylist(button.dataset.plId, track);
      closeModal();
      toast(added ? 'Added to the record.' : 'Already on that record.', added ? 'like' : 'info');
    });
  });
  $('#modal-new', modal).addEventListener('click', () => {
    closeModal();
    promptName({
      title: 'New record',
      hint: 'Give your playlist a name. You can rename it any time.',
      confirm: 'Create',
      onConfirm: (name) => {
        const playlist = store.createPlaylist(name);
        store.addToPlaylist(playlist.id, track);
        toast(`“${playlist.name}” created.`, 'like');
        location.hash = `#/local/${playlist.id}`;
      },
    });
  });
  $('#modal-cancel', modal).addEventListener('click', closeModal);
}

function openTrackMenu(track) {
  if (!track) return;
  const inQueue = player.queue.some((entry) => entry.id === track.id);
  const albumId = track.album?.id;
  const artistId = track.artists?.[0]?.id;
  const modal = openModal(`
    <h3>${esc(track.title)}</h3>
    <p>${esc(artistLine(track))}</p>
    <div class="modal-list">
      <button type="button" data-menu="playlist"><svg class="icon icon-sm"><use href="#i-plus"/></svg> Add to a local record</button>
      ${albumId ? `<button type="button" data-menu="album"><svg class="icon icon-sm"><use href="#i-disc"/></svg> Go to the album</button>` : ''}
      ${artistId ? `<button type="button" data-menu="artist"><svg class="icon icon-sm"><use href="#i-music"/></svg> Go to the artist</button>` : ''}
      <button type="button" data-menu="radio"><svg class="icon icon-sm"><use href="#i-radio"/></svg> Start a radio from this song</button>
      <button type="button" data-menu="queue"><svg class="icon icon-sm"><use href="#i-queue"/></svg> Add to the queue</button>
      ${inQueue ? '<button type="button" data-menu="remove"><svg class="icon icon-sm"><use href="#i-trash"/></svg> Remove from the queue</button>' : ''}
    </div>
    <div class="modal-actions"><button type="button" class="btn btn-ghost" id="modal-cancel">Close</button></div>`);

  $('#modal-cancel', modal).addEventListener('click', closeModal);
  $$('[data-menu]', modal).forEach((button) => {
    button.addEventListener('click', () => {
      const action = button.dataset.menu;
      closeModal();
      if (action === 'playlist') openPlaylistPicker(track);
      else if (action === 'album' && albumId) location.hash = `#/album/${albumId}`;
      else if (action === 'artist' && artistId) location.hash = `#/artist/${artistId}`;
      else if (action === 'radio') startRadio(track);
      else if (action === 'queue' && player.append([track])) toast('Added to the queue.');
      else if (action === 'remove') {
        const index = player.queue.findIndex((entry) => entry.id === track.id);
        if (index >= 0) { player.removeAt(index); toast('Removed from the queue.'); }
      }
    });
  });
}

/* -------------------------------------------------------------------------- */
/* Formatting fragments                                                       */
/* -------------------------------------------------------------------------- */

function linkArtist(artist) {
  if (!artist?.name) return '';
  return artist.id
    ? `<a data-act="nav" href="#/artist/${esc(artist.id)}">${esc(artist.name)}</a>`
    : esc(artist.name);
}

function trackArtists(track) {
  if (track?.artists?.length) return track.artists.filter((artist) => artist.name);
  if (track?.artistText) return [{ name: track.artistText, id: '' }];
  return [];
}

// Album and playlist endpoints return lean track objects: no artist, album
// reference or artwork. Fill those in from the parent so rows, the queue and
// the player all have something to show.
function hydrateTracks(tracks, { album = null, artistName = '' } = {}) {
  const albumArtists = album
    ? (album.artists?.length
      ? album.artists
      : String(album.artistText || '').split(',').map((name) => name.trim()).filter(Boolean).map((name) => ({ name, id: '' })))
    : [];
  return (tracks || []).map((track) => {
    const artists = track.artists?.length ? track.artists : albumArtists;
    return {
      ...track,
      artists,
      artistText: track.artistText || artists.map((artist) => artist.name).filter(Boolean).join(', ') || artistName,
      album: track.album || (album ? { id: album.id, name: album.title } : null),
      thumbnail: track.thumbnail || album?.thumbnail || '',
    };
  });
}

function songRow(track, {
  list = 'tracks', index = 0, showArt = false, remove = false, playlistId = '',
} = {}) {
  const isCurrent = player.current?.id === track.id;
  const liked = store.isSongLiked(track.id);
  const artists = trackArtists(track).map(linkArtist).filter(Boolean).join(', ');
  const album = track.album?.id
    ? `<span class="dot">·</span><a data-act="nav" href="#/album/${esc(track.album.id)}">${esc(track.album.name)}</a>`
    : '';
  const sub = [artists, album].filter(Boolean).join('') || '<span class="faint">Unknown artist</span>';
  return `
    <div class="song ${showArt ? 'with-art' : ''} ${isCurrent ? 'is-playing' : ''}" data-act="play-list" data-list="${esc(list)}" data-index="${index}" role="button" tabindex="0">
      <span class="song-index">${index + 1}</span>
      ${showArt ? `<span class="song-art">${artHtml(track)}</span>` : ''}
      <div class="song-main">
        <div class="song-title">${esc(track.title)}</div>
        <div class="song-sub">${sub}</div>
      </div>
      ${track.kind === 'video' ? '<span class="song-badge">Video</span>' : ''}
      <span class="song-dur">${esc(track.durationText || (track.duration ? fmtTime(track.duration) : '—'))}</span>
      <button class="song-act add" type="button" data-act="add-queue" data-list="${esc(list)}" data-index="${index}" aria-label="Add to queue"><svg class="icon icon-sm"><use href="#i-plus"/></svg></button>
      <button class="song-act ${liked ? 'liked' : ''}" type="button" data-act="like-song" data-like-kind="song" data-like-id="${esc(track.id)}" data-list="${esc(list)}" data-index="${index}" aria-label="Like song" aria-pressed="${liked}"><svg class="icon icon-sm"><use href="#i-heart"/></svg></button>
      <button class="song-act" type="button" data-act="track-menu" data-list="${esc(list)}" data-index="${index}" aria-label="Track options"><svg class="icon icon-sm"><use href="#i-more"/></svg></button>
      ${remove ? `<button class="song-act" type="button" data-act="remove-local" data-playlist-id="${esc(playlistId)}" data-track-id="${esc(track.id)}" aria-label="Remove from playlist"><svg class="icon icon-sm"><use href="#i-x"/></svg></button>` : ''}
    </div>`;
}

function cardHtml(item, { list = '', index = 0, round = false } = {}) {
  const kind = item.kind || 'song';
  const isSong = kind === 'song' || kind === 'video';
  const playAction = isSong ? 'play-card-item' : 'play-card';
  return `
    <div class="card ${round || kind === 'artist' ? 'round' : ''}" data-act="open-card" data-list="${esc(list)}" data-index="${index}" role="button" tabindex="0">
      <div class="card-art">
        ${artHtml(item)}
        <button class="card-play" type="button" data-act="${playAction}" data-list="${esc(list)}" data-index="${index}" data-kind="${esc(kind)}" data-id="${esc(item.id || '')}" aria-label="Play ${esc(itemTitle(item))}">
          <svg class="icon"><use href="#i-play"/></svg>
        </button>
      </div>
      <div class="card-meta">
        <div class="card-title ellipsis">${esc(itemTitle(item))}</div>
        <div class="card-sub ellipsis">${esc(itemSub(item))}</div>
      </div>
    </div>`;
}

function shelfHtml(title, items, { list, note = '', moreHref = '', em = '' } = {}) {
  if (!items?.length) return '';
  return `
    <section class="section">
      <div class="section-head">
        <h2>${esc(title)}${em ? ` <em>${esc(em)}</em>` : ''}</h2>
        ${moreHref ? `<a class="more" data-act="nav" href="${esc(moreHref)}">See all <svg class="icon icon-sm"><use href="#i-arrow-right"/></svg></a>` : ''}
      </div>
      ${note ? `<p class="section-note">${esc(note)}</p>` : ''}
      <div class="shelf">
        <div class="shelf-track">
          ${items.map((item, index) => cardHtml(item, { list, index, round: item.kind === 'artist' })).join('')}
        </div>
      </div>
    </section>`;
}

function tracklistHtml(tracks, { list = 'tracks', showArt = false, playlistId = '', remove = false } = {}) {
  return tracks.map((track, index) => songRow(track, { list, index, showArt, remove, playlistId })).join('');
}

function playlistCover(tracks) {
  const covers = tracks.slice(0, 4);
  if (!covers.length) {
    return `<div class="playlist-cover"><div class="empty-tile" style="grid-column:1/-1;grid-row:1/-1"><svg class="icon"><use href="#i-music"/></svg></div></div>`;
  }
  if (covers.length === 1) {
    return `<div class="playlist-cover">${artHtml(covers[0]).replace('<img', '<img class="single"')}</div>`;
  }
  const tiles = [...covers, ...Array(Math.max(0, 4 - covers.length)).fill(null)];
  return `<div class="playlist-cover">${tiles.map((track) => (track ? artHtml(track) : '<div class="empty-tile"><svg class="icon icon-sm"><use href="#i-music"/></svg></div>')).join('')}</div>`;
}

function detailActionsHtml({ playList, shuffleList, likeKind, entityId, liked, extra = '' }) {
  const likeButton = likeKind
    ? `<button class="btn btn-icon btn-ghost like-btn ${liked ? 'liked' : ''}" type="button" data-act="like-${likeKind}" data-like-kind="${likeKind}" data-like-id="${esc(entityId)}" aria-label="Save ${likeKind}"><svg class="icon"><use href="#i-heart"/></svg></button>`
    : '';
  return `
    <div class="detail-actions">
      <button class="btn btn-primary" type="button" data-act="play-list" data-list="${esc(playList)}" data-index="0"><svg class="icon icon-sm"><use href="#i-play"/></svg> Play</button>
      <button class="btn btn-ghost" type="button" data-act="shuffle-list" data-list="${esc(shuffleList)}"><svg class="icon icon-sm"><use href="#i-shuffle"/></svg> Shuffle</button>
      ${likeButton}
      ${extra}
    </div>`;
}

/* -------------------------------------------------------------------------- */
/* Skeleton / error views                                                     */
/* -------------------------------------------------------------------------- */

const skeletonRows = (count = 8) => `<div>${Array.from({ length: count }, () => `
  <div class="sk-row">
    <div class="skeleton sk-art"></div>
    <div class="sk-lines"><div class="skeleton sk-line" style="width:42%"></div><div class="skeleton sk-line" style="width:24%;height:8px"></div></div>
  </div>`).join('')}</div>`;

function detailSkeleton() {
  return `
    <div class="detail-hero">
      <div class="skeleton" style="aspect-ratio:1;border-radius:6px"></div>
      <div>
        <div class="skeleton sk-line" style="width:120px;margin-bottom:16px"></div>
        <div class="skeleton" style="height:64px;width:72%;margin-bottom:14px"></div>
        <div class="skeleton sk-line" style="width:220px"></div>
      </div>
    </div>
    ${skeletonRows(8)}`;
}

function errorView(error) {
  app.title = 'Something went quiet';
  return `
    <div style="padding:40px 0">
      <div class="errorbox">
        <h3>The catalogue didn’t answer.</h3>
        <p>${esc(error?.message || 'There was a problem reaching the music service.')}</p>
        <button class="btn btn-primary" type="button" data-act="retry">Try again</button>
      </div>
    </div>`;
}

function emptyView(title, text, action = '') {
  return `
    <div class="empty">
      <div class="glyph"><svg class="icon"><use href="#i-disc"/></svg></div>
      <h3>${esc(title)}</h3>
      <p>${esc(text)}</p>
      ${action}
    </div>`;
}

/* -------------------------------------------------------------------------- */
/* Home                                                                       */
/* -------------------------------------------------------------------------- */

function greeting() {
  const hour = new Date().getHours();
  if (hour < 5) return 'Still awake';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function pickFeatured(sections, likedAlbums, recent) {
  const items = sections.flatMap((section) => section.items || []);
  const album = items.find((item) => item.kind === 'album') || likedAlbums[0];
  if (album) {
    return {
      kind: 'album',
      id: album.id,
      title: itemTitle(album),
      sub: itemSub(album) || 'A record from the stacks',
      thumbnail: album.thumbnail,
      href: `#/album/${album.id}`,
      action: `data-act="play-card" data-kind="album" data-id="${esc(album.id)}"`,
    };
  }
  const track = recent[0] || items.find((item) => item.kind === 'song');
  if (track) {
    return {
      kind: 'track',
      id: track.id,
      title: itemTitle(track),
      sub: artistLine(track),
      thumbnail: track.thumbnail,
      href: track.album?.id ? `#/album/${track.album.id}` : '',
      action: `data-act="play-single" data-id="${esc(track.id)}"`,
    };
  }
  return null;
}

async function renderHome(token) {
  app.title = 'Home';
  viewEl.innerHTML = `
    <section class="hero">
      <div class="hero-copy">
        <div class="skeleton sk-line" style="width:150px;margin-bottom:20px"></div>
        <div class="skeleton" style="height:110px;width:80%;margin-bottom:18px"></div>
        <div class="skeleton sk-line" style="width:300px"></div>
      </div>
      <div class="skeleton" style="aspect-ratio:1;width:min(100%,360px);border-radius:4px;justify-self:end"></div>
    </section>
    ${skeletonRows(6)}`;

  const home = await api.home().catch(() => null);
  if (token !== app.renderToken) return;

  app.lists = {};
  const recent = store.state.recent.slice(0, 8);
  const likedAlbums = store.likedAlbums();
  const sections = (home?.sections || []).filter((section) => section.items?.length);
  const featured = pickFeatured(sections, likedAlbums, recent);
  const playlists = store.state.playlists.slice(0, 4);

  app.lists.recent = recent;

  const hero = featured ? `
    <section class="hero">
      <div class="hero-copy">
        <span class="kicker">${esc(greeting())} · Side A</span>
        <h1>Make a little room<br><em>for music.</em></h1>
        <p>An album-first listening room. Search the whole catalogue, follow the liner notes, and keep the records that stay with you.</p>
        <div class="hero-actions">
          <button class="btn btn-primary" type="button" ${featured.action}>
            <svg class="icon icon-sm"><use href="#i-play"/></svg> Play “${esc(featured.title)}”
          </button>
          ${player.current ? '<button class="btn btn-ghost" type="button" data-act="open-now"><svg class="icon icon-sm"><use href="#i-disc"/></svg> Resume listening</button>' : '<button class="btn btn-ghost" type="button" data-act="shuffle-liked"><svg class="icon icon-sm"><use href="#i-shuffle"/></svg> Shuffle liked songs</button>'}
        </div>
      </div>
      <div class="hero-sleeve">
        <a class="sleeve-wrap" ${featured.href ? `href="${esc(featured.href)}"` : `data-act="play-single" data-id="${esc(featured.id)}"`}>
          <span class="sticker">Side A · Featured</span>
          ${artHtml(featured)}
        </a>
        <div class="sleeve-caption">
          <div><strong>${esc(featured.title)}</strong><span>${esc(featured.sub)}</span></div>
          <span class="mono">SA–001</span>
        </div>
      </div>
    </section>` : `
    <section class="hero">
      <div class="hero-copy">
        <span class="kicker">${esc(greeting())} · Side A</span>
        <h1>Make a little room<br><em>for music.</em></h1>
        <p>Search the catalogue for a song, a record or an artist. Your listening room is ready.</p>
        <div class="hero-actions"><a class="btn btn-primary" href="#/search"><svg class="icon icon-sm"><use href="#i-search"/></svg> Start searching</a></div>
      </div>
      <div class="hero-sleeve"><div class="sleeve-wrap">${artHtml({ title: 'Side A' })}<span class="sticker">Side A · SA–001</span></div></div>
    </section>`;

  const recentSection = recent.length ? `
    <section class="section">
      <div class="section-head"><h2>Keep listening</h2><span class="more">${recent.length} recently played</span></div>
      <div class="continue-row">
        ${recent.map((track, index) => `
          <div class="continue-card" data-act="play-list" data-list="recent" data-index="${index}" role="button" tabindex="0">
            <div class="cover">${artHtml(track)}</div>
            <div class="info"><strong>${esc(track.title)}</strong><span>${esc(artistLine(track))}</span></div>
            <button class="go" type="button" data-act="play-list" data-list="recent" data-index="${index}" aria-label="Play ${esc(track.title)}"><svg class="icon icon-sm"><use href="#i-play"/></svg></button>
          </div>`).join('')}
      </div>
    </section>` : '';

  const albumSection = likedAlbums.length ? (() => {
    app.lists.likedAlbums = likedAlbums;
    return shelfHtml('On your shelf', likedAlbums, { list: 'likedAlbums', moreHref: '#/library?tab=albums' });
  })() : '';

  const playlistSection = playlists.length ? `
    <section class="section">
      <div class="section-head"><h2>Records you made</h2><a class="more" data-act="nav" href="#/library?tab=playlists">All records <svg class="icon icon-sm"><use href="#i-arrow-right"/></svg></a></div>
      <div class="library-grid">
        ${playlists.map((playlist) => {
          const tracks = store.playlistTracks(playlist);
          return `<a class="playlist-card" href="#/local/${esc(playlist.id)}">
            ${playlistCover(tracks)}
            <div class="card-meta"><div class="card-title ellipsis">${esc(playlist.name)}</div><div class="card-sub ellipsis">${tracks.length} song${tracks.length === 1 ? '' : 's'}</div></div>
          </a>`;
        }).join('')}
      </div>
    </section>` : '';

  const shelves = sections.map((section, index) => {
    const key = `s${index}`;
    app.lists[key] = section.items;
    return shelfHtml(section.title || 'From the stacks', section.items, { list: key });
  }).join('');

  const genres = ['Punjabi', 'Hindi', 'R&B', 'Hip-hop', 'Lo-fi', 'Jazz', 'Electronic', 'Classical'];

  viewEl.innerHTML = `
    ${hero}
    ${recentSection}
    ${albumSection}
    ${playlistSection}
    <section class="section">
      <div class="section-head"><h2>Follow a feeling</h2><span class="more">Search by mood</span></div>
      <div class="genre-chips">${genres.map((genre) => `<button class="chip" type="button" data-act="search-query" data-q="${esc(genre)}">${esc(genre)}</button>`).join('')}</div>
    </section>
    ${shelves || (home === null ? `<div class="errorbox"><h3>The front desk is quiet.</h3><p>YouTube Music couldn’t load the home feed, but search still works.</p><a class="btn btn-primary" href="#/search">Search the catalogue</a></div>` : '')}
  `;
}

/* -------------------------------------------------------------------------- */
/* Search                                                                     */
/* -------------------------------------------------------------------------- */

function searchTabs(query, active, counts = {}) {
  const tabs = [
    ['all', 'Everything'],
    ['songs', 'Songs'],
    ['albums', 'Records'],
    ['artists', 'Artists'],
    ['playlists', 'Playlists'],
  ];
  return `<div class="search-tabs">${tabs.map(([type, label]) => `
    <a class="chip ${active === type ? 'active' : ''}" href="#/search?q=${encodeURIComponent(query)}&type=${type}">${label}${counts[type] ? ` <span class="mono" style="font-size:9px;opacity:.65">${counts[type]}</span>` : ''}</a>`).join('')}</div>`;
}

async function renderSearch(token) {
  const query = (app.route.query.get('q') || '').trim();
  let type = (app.route.query.get('type') || 'songs').toLowerCase();
  if (![...SEARCH_TYPES, 'all'].includes(type)) type = 'songs';
  app.title = query ? `Search: ${query}` : 'Search';
  app.source = { type: 'search', title: query ? `Search · ${query}` : 'Search' };

  if (!query) {
    app.lists = {};
    const recentSearches = store.state.searches;
    const genres = ['Punjabi', 'Hindi', 'R&B', 'Hip-hop', 'Lo-fi', 'Jazz', 'Electronic', 'Classical', 'Bollywood', 'Indie'];
    viewEl.innerHTML = `
      <div class="page-head">
        <div><span class="kicker">02 · Search</span><h1>Search the <em>stacks.</em></h1><p class="sub">Every song, record and artist in the YouTube Music catalogue.</p></div>
      </div>
      ${recentSearches.length ? `<section class="section"><div class="section-head"><h2>Recent searches</h2></div><div class="genre-chips">${recentSearches.map((entry) => `<button class="chip" type="button" data-act="search-query" data-q="${esc(entry)}">${esc(entry)}</button>`).join('')}</div></section>` : ''}
      <section class="section">
        <div class="section-head"><h2>Start with a feeling</h2></div>
        <div class="genre-chips">${genres.map((genre) => `<button class="chip" type="button" data-act="search-query" data-q="${esc(genre)}">${esc(genre)}</button>`).join('')}</div>
      </section>
      ${emptyView('What are you in the mood for?', 'Type into the search field above. Try a song title, a record, or an artist’s name.', '<a class="btn btn-ghost" href="#/">Back home</a>')}
    `;
    return;
  }

  viewEl.innerHTML = `<div style="padding-top:10px">${skeletonRows(8)}</div>`;

  const fetches = type === 'all'
    ? Promise.all(SEARCH_TYPES.map((kind) => api.search(query, kind).catch(() => ({ items: [] }))))
    : api.search(query, type).catch((error) => ({ items: [], error }));

  const result = await fetches;
  if (token !== app.renderToken) return;

  const data = type === 'all'
    ? Object.fromEntries(SEARCH_TYPES.map((kind, index) => [kind, result[index]?.items || []]))
    : { [type]: result?.items || [] };
  const counts = Object.fromEntries(SEARCH_TYPES.map((kind) => [kind, data[kind]?.length || 0]));
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
  app.lists = {};

  let body = '';
  if (!total) {
    body = emptyView('No results in the stacks.', `Nothing matched “${query}”. Try a shorter search or a different spelling.`, '<button class="btn btn-ghost" type="button" data-act="search-query" data-q="">Clear search</button>');
  } else if (type === 'songs') {
    const songs = data.songs;
    app.lists.songs = songs;
    body = `
      <section class="section">
        <div class="section-head"><h2>Songs</h2><span class="more">${songs.length} found</span></div>
        <div class="tracklist">${tracklistHtml(songs, { list: 'songs', showArt: true })}</div>
      </section>`;
  } else if (type === 'albums') {
    app.lists.albums = data.albums;
    body = `<div class="search-grid">${data.albums.map((item, index) => cardHtml(item, { list: 'albums', index })).join('')}</div>`;
  } else if (type === 'artists') {
    app.lists.artists = data.artists;
    body = `<div class="search-grid">${data.artists.map((item, index) => cardHtml(item, { list: 'artists', index, round: true })).join('')}</div>`;
  } else if (type === 'playlists') {
    app.lists.playlists = data.playlists;
    body = `<div class="search-grid">${data.playlists.map((item, index) => cardHtml(item, { list: 'playlists', index })).join('')}</div>`;
  } else {
    if (data.songs?.length) {
      app.lists.songs = data.songs.slice(0, 5);
      body += `<section class="section"><div class="section-head"><h2>Songs</h2><a class="more" href="#/search?q=${encodeURIComponent(query)}&type=songs">All songs <svg class="icon icon-sm"><use href="#i-arrow-right"/></svg></a></div><div class="tracklist">${tracklistHtml(app.lists.songs, { list: 'songs', showArt: true })}</div></section>`;
    }
    if (data.albums?.length) {
      app.lists.albums = data.albums.slice(0, 6);
      body += `<section class="section"><div class="section-head"><h2>Records</h2><a class="more" href="#/search?q=${encodeURIComponent(query)}&type=albums">All records <svg class="icon icon-sm"><use href="#i-arrow-right"/></svg></a></div><div class="search-grid">${app.lists.albums.map((item, index) => cardHtml(item, { list: 'albums', index })).join('')}</div></section>`;
    }
    if (data.artists?.length) {
      app.lists.artists = data.artists.slice(0, 6);
      body += `<section class="section"><div class="section-head"><h2>Artists</h2><a class="more" href="#/search?q=${encodeURIComponent(query)}&type=artists">All artists <svg class="icon icon-sm"><use href="#i-arrow-right"/></svg></a></div><div class="search-grid">${app.lists.artists.map((item, index) => cardHtml(item, { list: 'artists', index, round: true })).join('')}</div></section>`;
    }
    if (data.playlists?.length) {
      app.lists.playlists = data.playlists.slice(0, 6);
      body += `<section class="section"><div class="section-head"><h2>Playlists</h2><a class="more" href="#/search?q=${encodeURIComponent(query)}&type=playlists">All playlists <svg class="icon icon-sm"><use href="#i-arrow-right"/></svg></a></div><div class="search-grid">${app.lists.playlists.map((item, index) => cardHtml(item, { list: 'playlists', index })).join('')}</div></section>`;
    }
  }

  viewEl.innerHTML = `
    <div class="page-head">
      <div><span class="kicker">02 · Search</span><h1>“${esc(query)}”</h1><p class="sub">${total} result${total === 1 ? '' : 's'} from the YouTube Music catalogue.</p></div>
    </div>
    ${searchTabs(query, type, counts)}
    ${body}`;
}

/* -------------------------------------------------------------------------- */
/* Album & playlist                                                           */
/* -------------------------------------------------------------------------- */

async function renderAlbum(token) {
  const id = app.route.parts[1];
  app.title = 'Record';
  viewEl.innerHTML = detailSkeleton();
  const album = await api.album(id);
  if (token !== app.renderToken) return;

  app.entity = album;
  const tracks = hydrateTracks(album.tracks, { album });
  app.entity = { ...album, tracks };
  app.lists = { tracks };
  app.source = { type: 'album', id, title: album.title };
  app.title = album.title;

  const half = Math.ceil(tracks.length / 2);
  const useSides = tracks.length > 6;
  const trackList = useSides
    ? `<div class="sides two">
        <div><div class="side-label">Side A</div><div class="tracklist">${tracks.slice(0, half).map((track, index) => songRow(track, { list: 'tracks', index })).join('')}</div></div>
        <div><div class="side-label">Side B</div><div class="tracklist">${tracks.slice(half).map((track, index) => songRow(track, { list: 'tracks', index: half + index })).join('')}</div></div>
      </div>`
    : `<div class="tracklist">${tracklistHtml(tracks, { list: 'tracks' })}</div>`;

  const artists = album.artists?.filter((artist) => artist.name) || [];
  const featuredArtists = [...new Set(tracks.flatMap((track) => trackArtists(track).map((artist) => artist.name)))].slice(0, 6);
  const artistLinks = artists.length
    ? artists.map(linkArtist).join(', ')
    : (tracks[0] ? trackArtists(tracks[0]).map(linkArtist).join(', ') : 'Unknown artist');

  viewEl.innerHTML = `
    <div class="detail-hero">
      <div class="detail-art"><div class="vinyl"></div>${artHtml(album)}</div>
      <div class="detail-copy">
        <span class="kicker">Album${album.year ? ` · ${esc(album.year)}` : ''}</span>
        <h1>${esc(album.title)}</h1>
        <div class="detail-meta">
          <span>${artistLinks}</span>
          ${tracks.length ? '<span class="dot">·</span>' : ''}
          ${tracks.length ? `<span>${tracks.length} song${tracks.length === 1 ? '' : 's'}</span>` : ''}
          ${album.durationText ? '<span class="dot">·</span>' : ''}
          ${album.durationText ? `<span>${esc(album.durationText)}</span>` : ''}
        </div>
        ${album.description ? `<p class="detail-desc clamp-3">${esc(album.description)}</p>` : ''}
        ${detailActionsHtml({
          playList: 'tracks', shuffleList: 'tracks', likeKind: 'album', entityId: album.id,
          liked: store.isAlbumLiked(album.id),
          extra: `<button class="btn btn-ghost btn-sm" type="button" data-act="add-album-queue"><svg class="icon icon-sm"><use href="#i-queue"/></svg> Queue</button>`,
        })}
      </div>
    </div>

    <div class="liner">
      <aside class="liner-notes">
        <h3>Liner notes</h3>
        <p>${album.description ? esc(album.description) : 'No liner notes for this record. The music will have to speak for itself.'}</p>
        <div class="rule"></div>
        <dl>
          <dt>Released</dt><dd>${esc(album.year || 'Unknown')}</dd>
          <dt>Songs</dt><dd>${tracks.length}</dd>
          <dt>Length</dt><dd>${esc(album.durationText || fmtLong(tracks.reduce((sum, track) => sum + (track.duration || 0), 0)))}</dd>
          ${featuredArtists.length ? `<dt>Featuring</dt><dd>${esc(featuredArtists.join(', '))}</dd>` : ''}
          <dt>Source</dt><dd>YouTube Music</dd>
        </dl>
      </aside>
      <div>
        ${trackList}
      </div>
    </div>`;
}

async function renderPlaylist(token) {
  const id = app.route.parts[1];
  app.title = 'Playlist';
  viewEl.innerHTML = detailSkeleton();
  const playlist = await api.playlist(id);
  if (token !== app.renderToken) return;

  app.entity = { ...playlist, kind: 'playlist' };
  const tracks = hydrateTracks(playlist.tracks);
  app.entity = { ...playlist, kind: 'playlist', tracks };
  app.lists = { tracks };
  app.source = { type: 'playlist', id, title: playlist.title };
  app.title = playlist.title;

  const total = tracks.reduce((sum, track) => sum + (track.duration || 0), 0);

  viewEl.innerHTML = `
    <div class="detail-hero">
      <div class="detail-art"><div class="vinyl"></div>${artHtml(playlist)}</div>
      <div class="detail-copy">
        <span class="kicker">Playlist</span>
        <h1>${esc(playlist.title)}</h1>
        <div class="detail-meta">
          <span>${esc(playlist.artistText || 'YouTube Music')}</span>
          ${tracks.length ? '<span class="dot">·</span>' : ''}
          ${tracks.length ? `<span>${tracks.length} song${tracks.length === 1 ? '' : 's'}</span>` : ''}
          <span class="dot">·</span><span>${esc(playlist.durationText || fmtLong(total))}</span>
        </div>
        ${playlist.description ? `<p class="detail-desc clamp-3">${esc(playlist.description)}</p>` : ''}
        ${detailActionsHtml({
          playList: 'tracks', shuffleList: 'tracks', likeKind: null, entityId: playlist.id,
          liked: false,
          extra: `<button class="btn btn-ghost btn-sm" type="button" data-act="add-album-queue"><svg class="icon icon-sm"><use href="#i-queue"/></svg> Queue</button>`,
        })}
      </div>
    </div>

    <div class="liner">
      <aside class="liner-notes">
        <h3>About this list</h3>
        <p>${playlist.description ? esc(playlist.description) : 'A playlist pulled from the public catalogue. Press play and let it run.'}</p>
        <div class="rule"></div>
        <dl>
          <dt>Songs</dt><dd>${tracks.length}</dd>
          <dt>Length</dt><dd>${esc(playlist.durationText || fmtLong(total))}</dd>
          <dt>Source</dt><dd>YouTube Music</dd>
        </dl>
      </aside>
      <div><div class="tracklist">${tracklistHtml(tracks, { list: 'tracks', showArt: true })}</div></div>
    </div>`;
}

/* -------------------------------------------------------------------------- */
/* Artist                                                                     */
/* -------------------------------------------------------------------------- */

async function renderArtist(token) {
  const id = app.route.parts[1];
  app.title = 'Artist';
  viewEl.innerHTML = detailSkeleton();
  const artist = await api.artist(id);
  if (token !== app.renderToken) return;

  app.entity = artist;
  app.lists = { top: artist.topSongs || [] };
  app.source = { type: 'artist', id, title: artist.title };
  app.title = artist.title;

  const top = artist.topSongs || [];
  const shelves = (artist.shelves || []).filter((shelf) => shelf.items?.length);

  const shelfHtmls = shelves.map((shelf, index) => {
    const key = `a${index}`;
    app.lists[key] = shelf.items;
    return shelfHtml(shelf.title || 'More', shelf.items, { list: key });
  }).join('');

  viewEl.innerHTML = `
    <div class="artist-hero">
      <div class="detail-art round">${artHtml(artist, { round: true })}</div>
      <div class="detail-copy">
        <span class="kicker">Artist</span>
        <h1>${esc(artist.title)}</h1>
        <div class="detail-meta">
          ${artist.subscribers ? `<span>${esc(artist.subscribers)}</span>` : '<span>On YouTube Music</span>'}
          ${top.length ? '<span class="dot">·</span><span>Top songs</span>' : ''}
        </div>
        ${artist.description ? `<p class="detail-desc clamp-3">${esc(artist.description)}</p>` : ''}
        ${detailActionsHtml({
          playList: 'top', shuffleList: 'top', likeKind: 'artist', entityId: artist.id,
          liked: store.isArtistLiked(artist.id),
        })}
      </div>
    </div>

    <div class="liner">
      <aside class="liner-notes">
        <h3>About the artist</h3>
        <p>${artist.description ? esc(artist.description) : 'No biography in the archive. Follow the records instead.'}</p>
        <div class="rule"></div>
        <dl>
          <dt>Top songs</dt><dd>${top.length}</dd>
          <dt>Collections</dt><dd>${shelves.length}</dd>
          <dt>Source</dt><dd>YouTube Music</dd>
        </dl>
      </aside>
      <div>
        ${top.length ? `<section class="section"><div class="section-head"><h2>Top songs</h2><span class="more">${top.length} tracks</span></div><div class="tracklist">${tracklistHtml(top, { list: 'top', showArt: true })}</div></section>` : emptyView('No top songs yet.', 'This artist has records in the catalogue but no ranked songs.', '')}
      </div>
    </div>

    ${shelfHtmls}`;
}

/* -------------------------------------------------------------------------- */
/* Library                                                                    */
/* -------------------------------------------------------------------------- */

function libraryTabs(active) {
  const tabs = [
    ['songs', 'Liked songs'],
    ['albums', 'Records'],
    ['artists', 'Artists'],
    ['playlists', 'Playlists'],
  ];
  return `<div class="library-tabs">${tabs.map(([key, label]) => `<a class="chip ${active === key ? 'active' : ''}" href="#/library?tab=${key}">${label}</a>`).join('')}</div>`;
}

function likedSongsSection(songs, { list = 'songs', full = false } = {}) {
  const total = songs.reduce((sum, track) => sum + (track.duration || 0), 0);
  return `
    <div class="detail-actions" style="margin:0 0 18px">
      <button class="btn btn-primary" type="button" data-act="play-list" data-list="${esc(list)}" data-index="0"><svg class="icon icon-sm"><use href="#i-play"/></svg> Play</button>
      <button class="btn btn-ghost" type="button" data-act="shuffle-list" data-list="${esc(list)}"><svg class="icon icon-sm"><use href="#i-shuffle"/></svg> Shuffle</button>
      <span class="mono faint" style="margin-left:auto">${songs.length} songs · ${fmtLong(total)}</span>
    </div>
    ${full ? `<div class="tracklist">${tracklistHtml(songs, { list, showArt: true })}</div>` : ''}`;
}

async function renderLibrary(token) {
  const tab = ['songs', 'albums', 'artists', 'playlists'].includes(app.route.query.get('tab'))
    ? app.route.query.get('tab')
    : 'songs';
  app.title = 'Your library';
  app.source = { type: 'library', title: 'Your library' };
  app.lists = {};

  const songs = store.likedSongs();
  const albums = store.likedAlbums();
  const artists = store.likedArtists();
  const playlists = store.state.playlists;

  app.lists.songs = songs;
  app.lists.albums = albums;
  app.lists.artists = artists;

  let body = '';
  if (tab === 'songs') {
    body = songs.length
      ? likedSongsSection(songs, { list: 'songs', full: true })
      : emptyView('No liked songs yet.', 'Tap the heart beside any song and it will be filed here.', '<a class="btn btn-primary" href="#/search">Find something to love</a>');
  } else if (tab === 'albums') {
    body = albums.length
      ? `<div class="library-grid">${albums.map((item, index) => cardHtml(item, { list: 'albums', index })).join('')}</div>`
      : emptyView('Your shelf is empty.', 'Save a record with the heart on its page and it will sit here.', '<a class="btn btn-ghost" href="#/search?q=albums&type=albums">Browse records</a>');
  } else if (tab === 'artists') {
    body = artists.length
      ? `<div class="library-grid">${artists.map((item, index) => cardHtml(item, { list: 'artists', index, round: true })).join('')}</div>`
      : emptyView('No artists followed.', 'Save an artist from their page to keep them close.', '<a class="btn btn-ghost" href="#/search?q=music&type=artists">Find artists</a>');
  } else {
    body = `
      <div class="detail-actions" style="margin:0 0 18px">
        <button class="btn btn-primary" type="button" data-act="create-playlist"><svg class="icon icon-sm"><use href="#i-plus"/></svg> New record</button>
      </div>
      ${playlists.length ? `<div class="lib-list">${playlists.map((playlist) => {
        const tracks = store.playlistTracks(playlist);
        return `<div class="lib-row" data-act="nav" data-href="#/local/${esc(playlist.id)}" role="button" tabindex="0">
          <div class="cover">${playlistCover(tracks)}</div>
          <div class="info"><strong>${esc(playlist.name)}</strong><span>${tracks.length} song${tracks.length === 1 ? '' : 's'}${tracks.length ? ` · ${fmtLong(tracks.reduce((sum, track) => sum + (track.duration || 0), 0))}` : ''}</span></div>
          <span class="mono faint">LOCAL</span>
          <span class="remove"><svg class="icon icon-sm"><use href="#i-chevron-right"/></svg></span>
        </div>`;
      }).join('')}</div>` : emptyView('No local records yet.', 'Make a playlist of your own. It lives on this device.', '<button class="btn btn-primary" type="button" data-act="create-playlist">Make your first record</button>')}`;
  }

  viewEl.innerHTML = `
    <div class="page-head">
      <div><span class="kicker">03 · Your library</span><h1>Your <em>listening room.</em></h1><p class="sub">${songs.length} liked songs · ${albums.length} records · ${artists.length} artists · ${playlists.length} local records</p></div>
    </div>
    ${libraryTabs(tab)}
    ${body}`;
}

async function renderLiked() {
  app.title = 'Liked songs';
  app.source = { type: 'liked', title: 'Liked songs' };
  app.lists = {};
  const songs = store.likedSongs();
  app.lists.songs = songs;

  viewEl.innerHTML = `
    <div class="page-head">
      <div><span class="kicker">04 · Liked songs</span><h1>Filed under <em>love.</em></h1><p class="sub">${songs.length} song${songs.length === 1 ? '' : 's'} you kept.</p></div>
    </div>
    ${songs.length ? likedSongsSection(songs, { list: 'songs', full: true }) : emptyView('Nothing filed under love.', 'Tap a heart beside a song and it will land here.', '<a class="btn btn-primary" href="#/search">Go find a song</a>')}`;
}

async function renderLocal() {
  const id = app.route.parts[1];
  const playlist = store.getPlaylist(id);
  if (!playlist) {
    app.title = 'Not found';
    viewEl.innerHTML = emptyView('That record is missing.', 'It may have been deleted from this device.', '<a class="btn btn-ghost" href="#/library?tab=playlists">Back to your records</a>');
    return;
  }

  app.entity = { ...playlist, kind: 'local' };
  app.source = { type: 'local', id, title: playlist.name };
  app.title = playlist.name;
  const tracks = store.playlistTracks(playlist);
  app.lists = { tracks };
  const total = tracks.reduce((sum, track) => sum + (track.duration || 0), 0);

  viewEl.innerHTML = `
    <div class="detail-hero">
      <div class="detail-art"><div class="vinyl"></div>${playlistCover(tracks)}</div>
      <div class="detail-copy">
        <span class="kicker">Local record · Side A</span>
        <h1>${esc(playlist.name)}</h1>
        <div class="detail-meta">
          <span>${tracks.length} song${tracks.length === 1 ? '' : 's'}</span>
          <span class="dot">·</span><span>${fmtLong(total)}</span>
          <span class="dot">·</span><span>On this device</span>
        </div>
        <div class="detail-actions">
          <button class="btn btn-primary" type="button" data-act="play-list" data-list="tracks" data-index="0"><svg class="icon icon-sm"><use href="#i-play"/></svg> Play</button>
          <button class="btn btn-ghost" type="button" data-act="shuffle-list" data-list="tracks"><svg class="icon icon-sm"><use href="#i-shuffle"/></svg> Shuffle</button>
          <button class="btn btn-icon btn-ghost" type="button" data-act="rename-playlist" data-id="${esc(playlist.id)}" aria-label="Rename record"><svg class="icon"><use href="#i-lyrics"/></svg></button>
          <button class="btn btn-icon btn-ghost" type="button" data-act="delete-playlist" data-id="${esc(playlist.id)}" aria-label="Delete record"><svg class="icon"><use href="#i-trash"/></svg></button>
        </div>
      </div>
    </div>
    ${tracks.length
      ? `<div class="tracklist">${tracklistHtml(tracks, { list: 'tracks', showArt: true, remove: true, playlistId: playlist.id })}</div>`
      : emptyView('This record is blank.', 'Add songs from any search or album with the “+” button.', '<a class="btn btn-primary" href="#/search">Find songs</a>')}`;
}

function renderNotFound() {
  app.title = 'Not found';
  viewEl.innerHTML = emptyView('This page slipped out of the sleeve.', 'The link may be old, or the record may have moved.', '<a class="btn btn-primary" href="#/">Back home</a>');
}

/* -------------------------------------------------------------------------- */
/* Router                                                                     */
/* -------------------------------------------------------------------------- */

function parseRoute() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, queryString = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const query = new URLSearchParams(queryString);
  const name = !parts.length ? 'home'
    : parts[0] === 'search' ? 'search'
      : parts[0] === 'album' ? 'album'
        : parts[0] === 'artist' ? 'artist'
          : parts[0] === 'playlist' ? 'playlist'
            : parts[0] === 'library' ? 'library'
              : parts[0] === 'liked' ? 'liked'
                : parts[0] === 'local' ? 'local'
                  : 'notfound';
  return { name, parts, query };
}

async function renderRoute() {
  const token = ++app.renderToken;
  const route = parseRoute();
  app.route = route;
  app.lists = {};
  app.listCounter = 0;
  app.source = { type: route.name };
  closeSuggestions();
  updateNav(route);
  if (route.name === 'search') searchInput.value = route.query.get('q') || '';
  window.scrollTo({ top: 0, behavior: 'instant' });
  updateDocumentTitle();

  const views = {
    home: renderHome,
    search: renderSearch,
    album: renderAlbum,
    artist: renderArtist,
    playlist: renderPlaylist,
    library: renderLibrary,
    liked: renderLiked,
    local: renderLocal,
    notfound: renderNotFound,
  };

  try {
    await (views[route.name] || renderNotFound)(token);
  } catch (error) {
    if (token === app.renderToken) viewEl.innerHTML = errorView(error);
  }

  if (token !== app.renderToken) return;
  syncLikes();
  syncViewPlaying();
  updateDocumentTitle();
  updateBackForward();
}

function updateBackForward() {
  const back = $('#go-back');
  if (back) back.disabled = history.length <= 1;
}

function go(href) {
  if (!href) return;
  const target = href.startsWith('#') ? href : `#${href}`;
  if (location.hash === target) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else {
    location.hash = target;
  }
}

/* -------------------------------------------------------------------------- */
/* Playback                                                                   */
/* -------------------------------------------------------------------------- */

function ensureSource() {
  return app.source || { type: 'list', title: 'Side A' };
}

async function fetchRadio(track) {
  if (!track?.id || app.radioFor === track.id) return;
  app.radioFor = track.id;
  try {
    const data = await api.upnext(track.id);
    const items = (data.items || []).filter((item) => item.kind === 'song' || item.kind === 'video');
    if (player.current?.id === track.id && items.length) {
      player.append(items.slice(0, 15));
    }
  } catch {
    /* radio is a bonus, not a requirement */
  }
}

async function playCollection(kind, id, options = {}) {
  try {
    let tracks = [];
    let source = { type: kind, id };
    if (kind === 'album') {
      const album = await api.album(id);
      tracks = hydrateTracks(album.tracks, { album });
      source = { type: 'album', id, title: album.title };
    } else if (kind === 'playlist') {
      const playlist = await api.playlist(id);
      tracks = hydrateTracks(playlist.tracks);
      source = { type: 'playlist', id, title: playlist.title };
    } else if (kind === 'artist') {
      const artist = await api.artist(id);
      tracks = artist.topSongs || [];
      source = { type: 'artist', id, title: artist.title };
    } else if (kind === 'local') {
      const playlist = store.getPlaylist(id);
      tracks = store.playlistTracks(playlist);
      source = { type: 'local', id, title: playlist?.name || 'Local record' };
    }
    if (!tracks.length) { toast('There is nothing to play here yet.'); return; }
    player.playQueue(tracks, 0, source, { shuffle: Boolean(options.shuffle) });
    store.remember(tracks[0]);
  } catch (error) {
    toast(error.message || 'Could not load that record.', 'error');
  }
}

function playSingle(track) {
  if (!track?.id) return;
  const source = { type: 'song', id: track.id, title: track.title };
  player.playQueue([track], 0, source);
  store.remember(track);
  fetchRadio(track);
}

async function startRadio(track) {
  if (!track?.id) return;
  try {
    const data = await api.upnext(track.id);
    const items = (data.items || []).filter((item) => item.kind === 'song' || item.kind === 'video').slice(0, 20);
    player.playQueue([track, ...items], 0, { type: 'radio', id: track.id, title: `Radio · ${track.title}` });
    store.remember(track);
    toast('Radio started.', 'info');
  } catch {
    playSingle(track);
  }
}

async function shuffleLiked() {
  const songs = store.likedSongs();
  if (!songs.length) { toast('Like a few songs first.'); go('#/search'); return; }
  player.playQueue(songs, Math.floor(Math.random() * songs.length), { type: 'liked', title: 'Liked songs' }, { shuffle: true });
  store.remember(songs[0]);
}

/* -------------------------------------------------------------------------- */
/* Player UI                                                                  */
/* -------------------------------------------------------------------------- */

function updateTransport(snapshot) {
  const playing = Boolean(snapshot.playing);
  $$('[data-control="play"]').forEach((button) => {
    button.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    button.querySelector('use')?.setAttribute('href', playing ? '#i-pause' : '#i-play');
  });
  playerEl.classList.toggle('playing', playing);
  $$('[data-control="shuffle"]').forEach((button) => button.classList.toggle('active', snapshot.shuffle));
  $$('[data-control="repeat"]').forEach((button) => {
    button.classList.toggle('active', snapshot.repeat !== 'off');
    button.classList.toggle('repeat-one-badge', snapshot.repeat === 'one');
    button.title = snapshot.repeat === 'one' ? 'Repeat one (r)' : snapshot.repeat === 'all' ? 'Repeat all (r)' : 'Repeat off (r)';
  });
  const icon = snapshot.muted || snapshot.volume === 0 ? '#i-volume-x' : '#i-volume';
  $('#volume-icon use')?.setAttribute('href', icon);
}

function setSliderFill(input, percent) {
  if (!input) return;
  input.style.setProperty('--fill', `${Math.max(0, Math.min(100, percent))}%`);
}

function updateProgress(snapshot) {
  const duration = snapshot.duration || 0;
  const percent = duration ? (snapshot.time / duration) * 100 : 0;
  const pairs = [
    [$('#player-seek'), $('#player-cur'), $('#player-dur')],
    [$('#np-seek'), $('#np-cur'), $('#np-dur')],
  ];
  for (const [seek, current, total] of pairs) {
    if (!seek) continue;
    if (document.activeElement !== seek) seek.value = String(Math.round(percent * 10));
    setSliderFill(seek, percent);
    current.textContent = fmtTime(snapshot.time);
    total.textContent = fmtTime(duration);
  }
  if (duration && 'mediaSession' in navigator && navigator.mediaSession.setPositionState) {
    try {
      navigator.mediaSession.setPositionState({ duration, position: Math.min(snapshot.time, duration), playbackRate: 1 });
    } catch { /* ignore */ }
  }
  updateLyricClock(snapshot.time);
}

function updateVolume(snapshot) {
  const percent = snapshot.muted ? 0 : snapshot.volume * 100;
  for (const input of [$('#player-volume'), $('#np-volume')]) {
    if (!input) continue;
    if (document.activeElement !== input) input.value = String(snapshot.muted ? 0 : snapshot.volume);
    setSliderFill(input, percent);
  }
}

function updatePlayerBar(snapshot) {
  const track = snapshot.current;
  if (!track) {
    playerEl.hidden = true;
    return;
  }
  playerEl.hidden = false;
  const art = $('#player-art');
  if (art) {
    art.src = track.thumbnail || '/icons/icon.svg';
    art.alt = '';
  }
  $('#player-title').textContent = track.title || 'Untitled';
  $('#player-artist').textContent = artistLine(track);
  const like = $('#player-like');
  if (like) {
    like.dataset.likeId = track.id;
    like.dataset.likeKind = 'song';
  }
  syncPreview(snapshot);
  updateTransport(snapshot);
  updateProgress(snapshot);
  updateVolume(snapshot);
  syncLikes();
}

function syncPreview(snapshot) {
  const preview = Boolean(snapshot.preview);
  $('#player-preview').hidden = !preview;
  const npTag = $('#np-preview');
  if (npTag) npTag.hidden = !preview;
  const track = snapshot.current;
  if (preview && track && !app.previewNotified.has(track.id)) {
    app.previewNotified.add(track.id);
    toast('Only a 30-second preview is available for this track.', 'info');
  }
}

function updateNowPlaying(snapshot) {
  if (nowEl.hidden) return;
  const track = snapshot.current;
  if (!track) {
    $('#np-title').textContent = 'Nothing playing';
    $('#np-artist').textContent = 'Pick a record from the library';
    const emptyTag = $('#np-preview');
    if (emptyTag) emptyTag.hidden = true;
    return;
  }
  $('#np-title').textContent = track.title || 'Untitled';
  const artists = trackArtists(track).map((artist) => (artist.id ? `<a data-act="nav" href="#/artist/${esc(artist.id)}">${esc(artist.name)}</a>` : esc(artist.name))).join(', ');
  $('#np-artist').innerHTML = artists || 'Unknown artist';
  $('#np-art').innerHTML = artHtml(track);
  const like = $('#np-like');
  if (like) {
    like.dataset.likeId = track.id;
    like.dataset.likeKind = 'song';
  }
  updateTransport(snapshot);
  updateProgress(snapshot);
  updateVolume(snapshot);
  syncPreview(snapshot);
  renderQueue();
  syncLikes();
}

function updateMediaSession(snapshot) {
  if (!('mediaSession' in navigator)) return;
  const track = snapshot.current;
  if (!track) {
    navigator.mediaSession.metadata = null;
    return;
  }
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || 'Untitled',
      artist: artistLine(track),
      album: track.album?.name || 'Side A',
      artwork: track.thumbnail ? [{ src: track.thumbnail, sizes: '512x512', type: 'image/jpeg' }] : [],
    });
  } catch { /* older browsers */ }
}

function savePlayerState(force = false) {
  const now = Date.now();
  if (!force && now - app.lastSave < 4000) return;
  app.lastSave = now;
  const snapshot = player.snapshot();
  if (!snapshot.current) {
    try { localStorage.removeItem(PLAYER_KEY); } catch { /* ignore */ }
    return;
  }
  try {
    const payload = {
      queue: player.queue.map(slimTrack).filter(Boolean).slice(0, 120),
      index: snapshot.index,
      source: snapshot.source,
      position: snapshot.time || player.pendingSeek || 0,
      shuffle: snapshot.shuffle,
      repeat: snapshot.repeat,
    };
    localStorage.setItem(PLAYER_KEY, JSON.stringify(payload));
  } catch { /* ignore */ }
}

function restorePlayer() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(PLAYER_KEY) || 'null'); } catch { saved = null; }
  if (saved) {
    player.volume = Number(store.state.settings.volume);
    player.restore(saved);
  }
  player.setVolume(Number.isFinite(Number(store.state.settings.volume)) ? Number(store.state.settings.volume) : 0.8);
}

/* -------------------------------------------------------------------------- */
/* Queue & lyrics                                                             */
/* -------------------------------------------------------------------------- */

function renderQueue() {
  const panel = $('#np-queue-panel');
  if (!panel) return;
  const queue = player.queue;
  $('#np-queue-count').textContent = queue.length ? `(${queue.length})` : '';
  if (!queue.length) {
    panel.innerHTML = emptyView('The queue is empty.', 'Play an album or add a song to get started.', '');
    return;
  }
  panel.innerHTML = `<div class="queue-list">${queue.map((track, index) => `
    <div class="queue-item ${index === player.index ? 'current' : ''}" data-act="queue-play" data-index="${index}" role="button" tabindex="0">
      <span class="q-num">${index + 1}</span>
      <span class="cover">${artHtml(track)}</span>
      <div style="min-width:0">
        <div class="q-title">${esc(track.title)}</div>
        <div class="q-sub">${esc(artistLine(track))}</div>
      </div>
      <span class="mono faint">${esc(track.durationText || (track.duration ? fmtTime(track.duration) : '—'))}</span>
      <button class="q-act" type="button" data-act="queue-remove" data-index="${index}" aria-label="Remove from queue"><svg class="icon icon-sm"><use href="#i-x"/></svg></button>
    </div>`).join('')}</div>`;
}

function parseLrc(text) {
  const lines = [];
  const seen = new Set();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const times = [];
    const rest = raw.replace(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g, (_match, minutes, seconds, fraction) => {
      const millis = fraction ? Number(fraction.padEnd(3, '0').slice(0, 3)) / 1000 : 0;
      times.push(Number(minutes) * 60 + Number(seconds) + millis);
      return '';
    });
    const content = rest.trim();
    if (!content) continue;
    for (const time of times) {
      const key = `${time.toFixed(2)}:${content}`;
      if (!seen.has(key)) {
        seen.add(key);
        lines.push({ time, text: content });
      }
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

function renderLyrics() {
  const panel = $('#np-lyrics-panel');
  if (!panel) return;
  const track = player.current;
  if (!track) {
    panel.innerHTML = emptyView('No song, no words.', 'Play a track to read along.', '');
    return;
  }

  if (app.lyrics.id !== track.id || app.lyrics.loading) {
    panel.innerHTML = `<div class="lyrics">${Array.from({ length: 9 }, (_, index) => `<div class="skeleton sk-line" style="width:${45 + ((index * 13) % 45)}%;height:16px;margin:16px auto"></div>`).join('')}</div>`;
    if (app.lyrics.id !== track.id) loadLyrics(track);
    return;
  }

  const data = app.lyrics.data;
  if (!data?.available) {
    panel.innerHTML = `
      <div class="lyrics-empty">
        <svg class="icon"><use href="#i-lyrics"/></svg>
        <div><strong style="font-family:var(--serif);font-size:22px;color:var(--ink)">No lyrics in the archive.</strong><br>This one is instrumental, or the words haven’t been transcribed.</div>
      </div>`;
    return;
  }

  if (data.synced) {
    const lines = parseLrc(data.synced);
    if (lines.length) {
      panel.innerHTML = `<div class="lyrics">${lines.map((line) => `<div class="lyric-line" data-act="lyrics-time" data-time="${line.time.toFixed(2)}">${esc(line.text)}</div>`).join('')}<div class="lyric-source">Synced lyrics · ${esc(data.source || 'LRCLIB')}</div></div>`;
      app.activeLyric = -1;
      updateLyricClock(player.snapshot().time);
      return;
    }
  }

  panel.innerHTML = `<div class="lyrics plain">${esc(data.text)}</div><div class="lyric-source">Lyrics · ${esc(data.source || 'YouTube Music')}</div>`;
}

async function loadLyrics(track) {
  const id = track.id;
  if (app.lyricsCache.has(id)) {
    app.lyrics = { id, loading: false, data: app.lyricsCache.get(id) };
    renderLyrics();
    return;
  }
  app.lyrics = { id, loading: true, data: null };
  renderLyrics();
  try {
    const data = await api.lyrics(track);
    app.lyricsCache.set(id, data);
    if (player.current?.id === id) {
      app.lyrics = { id, loading: false, data };
      renderLyrics();
    }
  } catch {
    const data = { available: false, text: '', synced: '', source: '' };
    app.lyricsCache.set(id, data);
    if (player.current?.id === id) {
      app.lyrics = { id, loading: false, data };
      renderLyrics();
    }
  }
}

function updateLyricClock(time) {
  if (nowEl.hidden || app.npTab !== 'lyrics') return;
  const panel = $('#np-lyrics-panel');
  if (!panel) return;
  const lines = $$('.lyric-line', panel);
  if (!lines.length) return;
  let active = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const at = Number(lines[index].dataset.time);
    if (Number.isFinite(at) && at <= time + 0.25) active = index;
    else if (Number.isFinite(at)) break;
  }
  if (active === app.activeLyric) return;
  lines.forEach((line, index) => line.classList.toggle('active', index === active));
  app.activeLyric = active;
  if (active >= 0) {
    const line = lines[active];
    const rect = line.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    if (rect.top < panelRect.top + 40 || rect.bottom > panelRect.bottom - 40) {
      line.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }
}

function openNow(panel = null) {
  if (!player.current) { toast('Play something first.'); return; }
  nowEl.hidden = false;
  document.body.style.overflow = 'hidden';
  if (panel) app.npTab = panel;
  switchNpTab(app.npTab);
  updateNowPlaying(player.snapshot());
  if (app.npTab === 'lyrics') loadLyrics(player.current);
}

function closeNow() {
  nowEl.hidden = true;
  document.body.style.overflow = '';
}

function switchNpTab(tab) {
  app.npTab = tab === 'lyrics' ? 'lyrics' : 'queue';
  $$('[data-np-tab]').forEach((button) => button.classList.toggle('active', button.dataset.npTab === app.npTab));
  $('#np-queue-panel').hidden = app.npTab !== 'queue';
  $('#np-lyrics-panel').hidden = app.npTab !== 'lyrics';
  if (app.npTab === 'queue') renderQueue();
  else {
    renderLyrics();
    if (player.current) loadLyrics(player.current);
  }
}

/* -------------------------------------------------------------------------- */
/* Likes sync                                                                 */
/* -------------------------------------------------------------------------- */

function syncLikes() {
  $$('[data-like-id]').forEach((button) => {
    const id = button.dataset.likeId;
    if (!id) return;
    const kind = button.dataset.likeKind || 'song';
    const liked = kind === 'song' ? store.isSongLiked(id) : kind === 'album' ? store.isAlbumLiked(id) : store.isArtistLiked(id);
    button.classList.toggle('liked', liked);
    button.setAttribute('aria-pressed', String(liked));
  });
  const playerLike = $('#player-like');
  if (playerLike) {
    const id = player.current?.id;
    playerLike.dataset.likeId = id || '';
    playerLike.dataset.likeKind = 'song';
    playerLike.classList.toggle('liked', Boolean(id && store.isSongLiked(id)));
  }
  const npLike = $('#np-like');
  if (npLike) {
    const id = player.current?.id;
    npLike.dataset.likeId = id || '';
    npLike.dataset.likeKind = 'song';
    npLike.classList.toggle('liked', Boolean(id && store.isSongLiked(id)));
  }
}

function syncViewPlaying() {
  const currentId = player.current?.id;
  $$('.song[data-list]').forEach((row) => {
    const listKey = row.dataset.list;
    const index = Number(row.dataset.index);
    const track = app.lists[listKey]?.[index];
    row.classList.toggle('is-playing', Boolean(currentId && track?.id === currentId));
  });
}

/* -------------------------------------------------------------------------- */
/* Suggestions                                                                */
/* -------------------------------------------------------------------------- */

function closeSuggestions() {
  suggestionsEl.innerHTML = '';
  app.suggestions = [];
  app.suggestionIndex = -1;
}

function renderSuggestions(items) {
  app.suggestions = items;
  app.suggestionIndex = -1;
  suggestionsEl.innerHTML = items.map((item, index) => `
    <button type="button" data-suggestion="${esc(item)}" data-index="${index}">
      <svg class="icon icon-sm"><use href="#i-search"/></svg>
      <span>${esc(item)}</span>
    </button>`).join('');
  $$('[data-suggestion]', suggestionsEl).forEach((button) => {
    button.addEventListener('click', () => {
      searchInput.value = button.dataset.suggestion;
      submitSearch();
    });
  });
}

let suggestionTimer = null;
function scheduleSuggestions() {
  const value = searchInput.value.trim();
  window.clearTimeout(suggestionTimer);
  if (value.length < 2) { closeSuggestions(); return; }
  suggestionTimer = window.setTimeout(async () => {
    app.suggestionController?.abort();
    app.suggestionController = new AbortController();
    try {
      const data = await api.suggestions(value, app.suggestionController.signal);
      if (searchInput.value.trim() === value) renderSuggestions((data.items || []).slice(0, 8));
    } catch { /* suggestions are optional */ }
  }, 220);
}

function moveSuggestion(direction) {
  if (!app.suggestions.length) return;
  app.suggestionIndex = (app.suggestionIndex + direction + app.suggestions.length) % app.suggestions.length;
  $$('[data-suggestion]', suggestionsEl).forEach((button, index) => {
    button.classList.toggle('active', index === app.suggestionIndex);
  });
}

function submitSearch() {
  const value = searchInput.value.trim();
  if (!value) return;
  closeSuggestions();
  searchInput.blur();
  store.rememberSearch(value);
  go(`#/search?q=${encodeURIComponent(value)}&type=${app.route.name === 'search' ? (app.route.query.get('type') || 'songs') : 'songs'}`);
}

/* -------------------------------------------------------------------------- */
/* Actions                                                                    */
/* -------------------------------------------------------------------------- */

function collectionItem(target) {
  const holder = target.closest('[data-list]');
  const listKey = target.dataset.list || holder?.dataset.list;
  const index = Number(target.dataset.index ?? holder?.dataset.index ?? -1);
  const list = listKey ? app.lists[listKey] : null;
  return { list, index, item: list && index >= 0 ? list[index] : null };
}

async function handleAction(event) {
  const target = event.target.closest('[data-act]');
  if (!target) return;
  const act = target.dataset.act;
  const { list, index, item } = collectionItem(target);

  switch (act) {
    case 'nav': {
      event.preventDefault();
      go(target.dataset.href || target.getAttribute('href'));
      break;
    }

    case 'play-list': {
      event.preventDefault();
      if (!list?.length) break;
      const start = Number.isFinite(index) && index >= 0 ? index : 0;
      player.playQueue(list, start, ensureSource());
      store.remember(list[start]);
      if (list.length === 1) fetchRadio(list[start]);
      break;
    }

    case 'shuffle-list': {
      event.preventDefault();
      if (!list?.length) break;
      const start = Math.floor(Math.random() * list.length);
      player.playQueue(list, start, ensureSource(), { shuffle: true });
      store.remember(list[start]);
      toast('Shuffling the record.');
      break;
    }

    case 'play-card': {
      event.preventDefault();
      playCollection(target.dataset.kind, target.dataset.id);
      break;
    }

    case 'play-card-item': {
      event.preventDefault();
      if (item) playSingle(item);
      break;
    }

    case 'play-single': {
      event.preventDefault();
      if (item) playSingle(item);
      else if (target.dataset.id) {
        const track = store.state.tracks[target.dataset.id]
          || store.state.recent.find((entry) => entry.id === target.dataset.id)
          || (app.entity?.id === target.dataset.id ? app.entity : null);
        if (track) playSingle(track);
      }
      break;
    }

    case 'open-card': {
      event.preventDefault();
      if (!item) break;
      if (item.kind === 'song' || item.kind === 'video' || !item.kind) playSingle(item);
      else if (item.kind === 'album') go(`#/album/${item.id}`);
      else if (item.kind === 'artist') go(`#/artist/${item.id}`);
      else if (item.kind === 'playlist') go(`#/playlist/${item.id}`);
      break;
    }

    case 'like-song': {
      event.preventDefault();
      const id = target.dataset.likeId;
      const track = item || store.state.tracks[id] || store.state.songs[id] || (player.current?.id === id ? player.current : null);
      if (!track) break;
      const liked = store.toggleSong(track);
      toast(liked ? 'Filed under love.' : 'Removed from liked songs.', liked ? 'like' : 'info');
      syncLikes();
      break;
    }

    case 'like-current': {
      const track = player.current;
      if (!track) break;
      const liked = store.toggleSong(track);
      toast(liked ? 'Filed under love.' : 'Removed from liked songs.', liked ? 'like' : 'info');
      syncLikes();
      break;
    }

    case 'like-album': {
      if (!app.entity) break;
      const liked = store.toggleAlbum(app.entity);
      toast(liked ? 'Record saved to your shelf.' : 'Record removed from your shelf.', liked ? 'like' : 'info');
      syncLikes();
      break;
    }

    case 'like-artist': {
      if (!app.entity) break;
      const liked = store.toggleArtist(app.entity);
      toast(liked ? 'Artist followed.' : 'Artist removed.', liked ? 'like' : 'info');
      syncLikes();
      break;
    }

    case 'add-queue': {
      event.preventDefault();
      if (item && player.append([item])) toast('Added to the queue.');
      break;
    }

    case 'add-album-queue': {
      if (!list?.length) break;
      const added = player.append(list);
      toast(added ? `${added} song${added === 1 ? '' : 's'} added to the queue.` : 'Already in the queue.');
      break;
    }

    case 'track-menu': {
      event.preventDefault();
      openTrackMenu(item || player.current);
      break;
    }

    case 'radio': {
      if (item) startRadio(item);
      break;
    }

    case 'radio-current': {
      if (player.current) startRadio(player.current);
      break;
    }

    case 'open-now': {
      openNow();
      break;
    }

    case 'close-now': {
      closeNow();
      break;
    }

    case 'open-panel': {
      openNow(target.dataset.panel);
      break;
    }

    case 'queue-play': {
      player.playIndex(Number(target.dataset.index) || 0);
      break;
    }

    case 'queue-remove': {
      player.removeAt(Number(target.dataset.index) || 0);
      break;
    }

    case 'clear-queue': {
      player.clear();
      closeNow();
      toast('Queue cleared.');
      break;
    }

    case 'create-playlist': {
      promptName({
        title: 'New local record',
        hint: 'A playlist that lives on this device. Name it something you’ll remember.',
        confirm: 'Create',
        onConfirm: (name) => {
          const playlist = store.createPlaylist(name);
          toast(`“${playlist.name}” created.`, 'like');
          go(`#/local/${playlist.id}`);
        },
      });
      break;
    }

    case 'rename-playlist': {
      const playlist = store.getPlaylist(target.dataset.id);
      if (!playlist) break;
      promptName({
        title: 'Rename this record',
        hint: 'The songs stay; only the sleeve changes.',
        value: playlist.name,
        confirm: 'Save',
        onConfirm: (name) => { store.renamePlaylist(playlist.id, name); toast('Renamed.', 'like'); },
      });
      break;
    }

    case 'delete-playlist': {
      const playlist = store.getPlaylist(target.dataset.id);
      if (!playlist) break;
      confirmAction({
        title: `Delete “${playlist.name}”?`,
        hint: 'This removes the local playlist. The songs themselves stay in the catalogue.',
        confirm: 'Delete record',
        onConfirm: () => {
          store.deletePlaylist(playlist.id);
          toast('Record deleted.');
          go('#/library?tab=playlists');
        },
      });
      break;
    }

    case 'remove-local': {
      store.removeFromPlaylist(target.dataset.playlistId, target.dataset.trackId);
      toast('Removed from the record.');
      break;
    }

    case 'open-playlist-picker': {
      if (item) openPlaylistPicker(item);
      break;
    }

    case 'search-query': {
      const query = target.dataset.q;
      if (!query) { searchInput.value = ''; go('#/search'); break; }
      searchInput.value = query;
      store.rememberSearch(query);
      go(`#/search?q=${encodeURIComponent(query)}&type=songs`);
      break;
    }

    case 'shuffle-liked': {
      shuffleLiked();
      break;
    }

    case 'retry': {
      renderRoute();
      break;
    }

    case 'lyrics-time': {
      player.seek(Number(target.dataset.time) || 0);
      break;
    }

    case 'theme': {
      toggleTheme();
      break;
    }

    default:
      break;
  }
}

/* -------------------------------------------------------------------------- */
/* Events                                                                     */
/* -------------------------------------------------------------------------- */

function wireEvents() {
  document.addEventListener('click', (event) => {
    if (!event.target.closest('[data-act]')) return;
    handleAction(event);
  });

  $('#search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    submitSearch();
  });

  searchInput.addEventListener('input', () => {
    scheduleSuggestions();
  });

  searchInput.addEventListener('focus', () => {
    if (searchInput.value.trim().length >= 2) scheduleSuggestions();
  });

  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); moveSuggestion(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); moveSuggestion(-1); }
    else if (event.key === 'Enter') {
      if (app.suggestionIndex >= 0 && app.suggestions[app.suggestionIndex]) {
        event.preventDefault();
        searchInput.value = app.suggestions[app.suggestionIndex];
        submitSearch();
      }
    } else if (event.key === 'Escape') {
      closeSuggestions();
      searchInput.blur();
    }
  });

  document.addEventListener('click', (event) => {
    if (!event.target.closest('.search-mini')) closeSuggestions();
  });

  $$('[data-control]').forEach((button) => {
    button.addEventListener('click', () => {
      const control = button.dataset.control;
      if (control === 'play') player.toggle();
      else if (control === 'next') player.next();
      else if (control === 'prev') player.prev();
      else if (control === 'shuffle') { player.toggleShuffle(); toast(player.shuffle ? 'Shuffle on.' : 'Shuffle off.'); }
      else if (control === 'repeat') {
        player.cycleRepeat();
        toast(player.repeat === 'one' ? 'Repeating this song.' : player.repeat === 'all' ? 'Repeating the queue.' : 'Repeat off.');
      } else if (control === 'mute') player.toggleMute();
    });
  });

  for (const input of [$('#player-seek'), $('#np-seek')]) {
    if (!input) continue;
    input.addEventListener('input', () => {
      const duration = player.snapshot().duration || 0;
      player.seek((Number(input.value) / 1000) * duration);
      setSliderFill(input, Number(input.value) / 10);
    });
  }

  for (const input of [$('#player-volume'), $('#np-volume')]) {
    if (!input) continue;
    input.addEventListener('input', () => {
      const value = Number(input.value);
      player.setVolume(value);
      store.setSetting('volume', value);
      setSliderFill(input, value * 100);
    });
  }

  $$('[data-np-tab]').forEach((button) => {
    button.addEventListener('click', () => switchNpTab(button.dataset.npTab));
  });

  $('#theme-toggle')?.addEventListener('click', toggleTheme);
  $('#top-theme')?.addEventListener('click', toggleTheme);
  $('#go-back')?.addEventListener('click', () => history.back());
  $('#go-forward')?.addEventListener('click', () => history.forward());

  window.addEventListener('hashchange', renderRoute);

  document.addEventListener('keydown', (event) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable;
    if (event.key === '/' && !typing) {
      event.preventDefault();
      searchInput.focus();
      return;
    }
    if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === ' ') {
      if (nowEl.hidden) event.preventDefault();
      player.toggle();
    } else if (event.key.toLowerCase() === 'n') player.next();
    else if (event.key.toLowerCase() === 'p') player.prev();
    else if (event.key.toLowerCase() === 's') player.toggleShuffle();
    else if (event.key.toLowerCase() === 'r') player.cycleRepeat();
    else if (event.key === 'Escape') {
      if (!nowEl.hidden) closeNow();
      else closeModal();
    }
  });

  gatewayPlayerEvents();
  gatewayStoreEvents();
  wireMediaSession();
}

function gatewayPlayerEvents() {
  player.on('track', (snapshot) => {
    updatePlayerBar(snapshot);
    updateNowPlaying(snapshot);
    updateMediaSession(snapshot);
    app.lyrics = { id: null, loading: false, data: null };
    app.activeLyric = -1;
    if (!nowEl.hidden) {
      renderLyrics();
      if (app.npTab === 'lyrics' && snapshot.current) loadLyrics(snapshot.current);
    }
    if (snapshot.current) store.remember(snapshot.current);
    savePlayerState(true);
    syncViewPlaying();
    syncLikes();
  });

  player.on('state', (snapshot) => {
    updatePlayerBar(snapshot);
    updateTransport(snapshot);
    updateVolume(snapshot);
    updateMediaSession(snapshot);
    updateNowPlaying(snapshot);
    savePlayerState();
  });

  player.on('time', (snapshot) => {
    updateProgress(snapshot);
    savePlayerState();
  });

  player.on('queue', () => {
    if (!nowEl.hidden) renderQueue();
    savePlayerState(true);
    syncViewPlaying();
  });

  player.on('blocked', () => {
    toast('Tap play to start the audio.', 'info');
  });

  player.on('error', ({ track }) => {
    if (!track?.id) return;
    const firstFailure = !app.failedTracks.has(track.id);
    app.failedTracks.add(track.id);
    if (firstFailure) toast(`Couldn’t play “${track.title}”. Skipping.`, 'error');
    window.setTimeout(() => {
      if (player.current?.id !== track.id) return;
      if (player.queue.length > 1) player.next();
      else player.pause();
    }, 1600);
  });

  player.on('queueend', async (snapshot) => {
    if (app.radioLoading) return;
    const track = snapshot.current;
    if (!track) return;
    app.radioLoading = true;
    try {
      const before = player.queue.length;
      const data = await api.upnext(track.id);
      const items = (data.items || []).filter((item) => item.kind === 'song' || item.kind === 'video');
      const added = player.append(items.slice(0, 15));
      if (added) player.playIndex(Math.min(before, player.queue.length - 1));
      else toast('That’s the end of the record.');
    } catch {
      toast('That’s the end of the record.');
    } finally {
      app.radioLoading = false;
    }
  });
}

function gatewayStoreEvents() {
  store.on(() => {
    renderRail();
    syncLikes();
    const route = app.route;
    if (route?.name === 'liked' || route?.name === 'local' || (route?.name === 'library' && route.query.get('tab') !== 'playlists')) {
      renderRoute();
    }
  });
}

function wireMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const handlers = {
    play: () => player.play(),
    pause: () => player.pause(),
    previoustrack: () => player.prev(),
    nexttrack: () => player.next(),
    seekbackward: (details) => player.seek((player.snapshot().time || 0) - (details.seekOffset || 10)),
    seekforward: (details) => player.seek((player.snapshot().time || 0) + (details.seekOffset || 10)),
    seekto: (details) => { if (typeof details.seekTime === 'number') player.seek(details.seekTime); },
  };
  for (const [name, handler] of Object.entries(handlers)) {
    try { navigator.mediaSession.setActionHandler(name, handler); } catch { /* ignore */ }
  }
}

/* -------------------------------------------------------------------------- */
/* Updates                                                                    */
/* -------------------------------------------------------------------------- */

function versionParts(value) {
  return String(value || '')
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .map((part) => Number.parseInt(part, 10) || 0);
}

function isNewerVersion(candidate, current) {
  const next = versionParts(candidate);
  const now = versionParts(current);
  const length = Math.max(next.length, now.length);
  for (let i = 0; i < length; i += 1) {
    const a = next[i] || 0;
    const b = now[i] || 0;
    if (a !== b) return a > b;
  }
  return false;
}

function inlineNotes(text) {
  return esc(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}

function releaseNotesHtml(body) {
  const lines = String(body || '').split(/\r?\n/);
  const html = [];
  let inList = false;
  const closeList = () => {
    if (inList) { html.push('</ul>'); inList = false; }
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const listItem = line.match(/^[-*]\s+(.*)$/);
    if (listItem) {
      if (!inList) { html.push('<ul>'); inList = true; }
      html.push(`<li>${inlineNotes(listItem[1])}</li>`);
      continue;
    }
    closeList();
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      html.push(`<h4>${inlineNotes(heading[1])}</h4>`);
    } else {
      html.push(`<p>${inlineNotes(line)}</p>`);
    }
  }
  closeList();
  return html.join('');
}

function showUpdatePrompt(release, latest) {
  const asset = (release.assets || []).find((item) => /\.apk$/i.test(item.name || ''));
  const target = asset?.browser_download_url || release.html_url;
  const notes = releaseNotesHtml(release.body);
  const modal = openModal(`
    <div class="update-eyebrow">New pressing</div>
    <h3>Version ${esc(latest)}</h3>
    <p class="update-lede">You’re on ${esc(APP_VERSION)}. A newer edition of Side A is ready to install.</p>
    <div class="update-notes">${notes || '<p>Bug fixes and polish. Tap update to install the latest release.</p>'}</div>
    <div class="modal-actions">
      <button type="button" class="btn btn-ghost" id="update-later">Later</button>
      <button type="button" class="btn btn-primary" id="update-now">Update now</button>
    </div>`);
  $('#update-later', modal).addEventListener('click', closeModal);
  $('#update-now', modal).addEventListener('click', () => {
    try {
      if (IS_NATIVE_APP) {
        // Capacitor hands external http(s) links to the system browser.
        location.href = target;
      } else {
        const opened = window.open(target, '_blank');
        if (opened) opened.opener = null;
        else location.href = target;
      }
    } catch {
      location.href = target;
    }
    closeModal();
  });
}

let updateCheckAttempts = 0;

async function checkForUpdate() {
  if (updateCheckAttempts >= 3) return;
  updateCheckAttempts += 1;
  try {
    const response = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`GitHub release lookup failed (${response.status})`);
    const release = await response.json();
    if (!release || release.draft || release.prerelease) return;
    const latest = String(release.tag_name || '').replace(/^v/i, '');
    if (!latest || !isNewerVersion(latest, APP_VERSION)) return;
    showUpdatePrompt(release, latest);
  } catch {
    // Offline, rate limited, or blocked — retry a couple of times this session.
    if (updateCheckAttempts < 3) {
      window.setTimeout(checkForUpdate, updateCheckAttempts * 15000);
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Boot                                                                       */
/* -------------------------------------------------------------------------- */

function boot() {
  const systemTheme = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'night' : 'paper';
  applyTheme(store.state.settings.theme || systemTheme);
  restorePlayer();
  renderRail();
  wireEvents();
  updateVolume(player.snapshot());
  updateProgress(player.snapshot());
  updateTransport(player.snapshot());

  if (player.current) {
    updatePlayerBar(player.snapshot());
    updateNowPlaying(player.snapshot());
    updateMediaSession(player.snapshot());
  }

  window.addEventListener('online', () => toast('Back online.'));
  window.addEventListener('offline', () => toast('You’re offline. Playback will need a connection.', 'error'));

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => { /* optional */ });
    });
  }

  renderRoute();

  // Only the installed Android app checks for a newer APK; the website does not.
  if (IS_NATIVE_APP) window.setTimeout(checkForUpdate, 1200);
}

boot();
