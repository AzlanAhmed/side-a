/* Side A — the turntable. Queue, shuffle, repeat and a single audio element. */

import { audioUrl } from './api.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function sameTrack(a, b) {
  return Boolean(a && b && a.id === b.id);
}

function shuffled(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

export class Player {
  constructor(audio) {
    this.audio = audio;
    this.queue = [];
    this.originalQueue = [];
    this.index = -1;
    this.source = null;
    this.shuffle = false;
    this.repeat = 'off';
    this.pendingSeek = 0;
    this.volume = 0.8;
    this.loading = false;
    this.preview = false;
    this.listeners = new Map();

    audio.addEventListener('timeupdate', () => this.emit('time', this.snapshot()));
    audio.addEventListener('loadedmetadata', () => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      const fullLength = Number(this.current?.duration) || 0;
      this.preview = Boolean(duration > 0 && duration <= 40 && fullLength > 60);
      if (this.pendingSeek > 0 && duration > 0) {
        try { audio.currentTime = clamp(this.pendingSeek, 0, Math.max(0, duration - 0.5)); } catch { /* ignore */ }
      }
      this.pendingSeek = 0;
      this.loading = false;
      this.emit('time', this.snapshot());
      this.emit('state', this.snapshot());
    });
    audio.addEventListener('play', () => { this.loading = false; this.emit('state', this.snapshot()); });
    audio.addEventListener('pause', () => this.emit('state', this.snapshot()));
    audio.addEventListener('playing', () => { this.loading = false; this.emit('state', this.snapshot()); });
    audio.addEventListener('waiting', () => { this.loading = true; this.emit('state', this.snapshot()); });
    audio.addEventListener('canplay', () => { this.loading = false; this.emit('state', this.snapshot()); });
    audio.addEventListener('ended', () => this.handleEnded());
    audio.addEventListener('error', () => {
      if (!this.current || !audio.getAttribute('src')) return;
      this.emit('error', { track: this.current, error: audio.error });
    });
  }

  on(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(handler);
    return () => this.listeners.get(type)?.delete(handler);
  }

  emit(type, detail) {
    const handlers = this.listeners.get(type);
    if (!handlers) return;
    for (const handler of handlers) {
      try { handler(detail); } catch (error) { console.error('[player]', error); }
    }
  }

  get current() {
    return this.queue[this.index] || null;
  }

  get playing() {
    return Boolean(this.audio.src) && !this.audio.paused && !this.audio.ended;
  }

  snapshot() {
    const duration = Number.isFinite(this.audio.duration) && this.audio.duration > 0
      ? this.audio.duration
      : Number(this.current?.duration) || 0;
    return {
      current: this.current,
      index: this.index,
      queue: this.queue,
      source: this.source,
      shuffle: this.shuffle,
      repeat: this.repeat,
      playing: this.playing,
      loading: this.loading,
      preview: this.preview,
      time: Number(this.audio.currentTime) || 0,
      duration,
      volume: this.volume,
      muted: this.audio.muted,
    };
  }

  playQueue(tracks, startIndex = 0, source = null, options = {}) {
    const list = (tracks || []).filter((track) => track?.id);
    if (!list.length) return false;

    const start = clamp(Number(startIndex) || 0, 0, list.length - 1);
    const shuffle = options.shuffle === undefined ? this.shuffle : Boolean(options.shuffle);

    this.originalQueue = [...list];
    this.shuffle = shuffle;
    this.source = source || null;

    if (shuffle) {
      const first = list[start];
      this.queue = [first, ...shuffled(list.filter((track) => track.id !== first.id))];
      this.index = 0;
    } else {
      this.queue = [...list];
      this.index = start;
    }

    this.emit('queue', this.snapshot());
    this.load(this.current, true, options.position || 0);
    return true;
  }

  restore(saved) {
    if (!saved || !Array.isArray(saved.queue) || !saved.queue.length) return false;
    this.queue = saved.queue.filter((track) => track?.id);
    if (!this.queue.length) return false;
    this.originalQueue = [...this.queue];
    this.index = clamp(Number(saved.index) || 0, 0, this.queue.length - 1);
    this.source = saved.source || null;
    this.shuffle = Boolean(saved.shuffle);
    this.repeat = saved.repeat || 'off';
    this.pendingSeek = Number(saved.position) || 0;
    this.audio.volume = this.volume;
    this.emit('track', this.snapshot());
    this.emit('queue', this.snapshot());
    this.emit('state', this.snapshot());
    this.emit('time', this.snapshot());
    return true;
  }

  load(track, autoplay = true, position = 0) {
    if (!track?.id) return;
    this.pendingSeek = Math.max(0, Number(position) || 0);
    this.loading = true;
    this.preview = false;
    this.audio.src = audioUrl(track);
    this.audio.load();
    this.audio.volume = this.volume;

    this.emit('track', this.snapshot());
    this.emit('state', this.snapshot());

    if (autoplay) {
      const promise = this.audio.play();
      if (promise?.catch) {
        promise.catch((error) => {
          this.loading = false;
          this.emit('blocked', { track, error });
          this.emit('state', this.snapshot());
        });
      }
    }
  }

  playIndex(index, options = {}) {
    if (!this.queue.length) return;
    this.index = clamp(Number(index) || 0, 0, this.queue.length - 1);
    this.load(this.current, options.autoplay !== false, options.position || 0);
  }

  play() {
    if (!this.current) {
      if (this.queue.length) this.playIndex(Math.max(0, this.index));
      return;
    }
    if (!this.audio.getAttribute('src')) {
      this.load(this.current, true, this.pendingSeek);
      return;
    }
    const promise = this.audio.play();
    if (promise?.catch) promise.catch((error) => this.emit('blocked', { track: this.current, error }));
  }

  pause() {
    this.audio.pause();
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  next(auto = false) {
    if (!this.queue.length) return;
    if (this.index < this.queue.length - 1) {
      this.playIndex(this.index + 1);
      return;
    }
    if (this.repeat === 'all') {
      this.playIndex(0);
      return;
    }
    if (auto) {
      this.pause();
      this.emit('queueend', this.snapshot());
      this.emit('state', this.snapshot());
      return;
    }
    this.playIndex(0);
  }

  prev() {
    if (!this.queue.length) return;
    if ((Number(this.audio.currentTime) || 0) > 3) {
      this.seek(0);
      return;
    }
    if (this.index > 0) {
      this.playIndex(this.index - 1);
      return;
    }
    if (this.repeat === 'all') {
      this.playIndex(this.queue.length - 1);
      return;
    }
    this.seek(0);
  }

  handleEnded() {
    if (!this.queue.length) return;
    if (this.repeat === 'one') {
      this.seek(0);
      this.play();
      return;
    }
    this.next(true);
  }

  seek(seconds) {
    const value = Math.max(0, Number(seconds) || 0);
    const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
    const target = duration ? clamp(value, 0, Math.max(0, duration - 0.4)) : value;
    if (Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
      try { this.audio.currentTime = target; } catch { /* ignore */ }
      this.emit('time', this.snapshot());
    } else {
      this.pendingSeek = target;
    }
  }

  setVolume(value) {
    this.volume = clamp(Number(value) || 0, 0, 1);
    this.audio.volume = this.volume;
    if (this.volume > 0) this.audio.muted = false;
    this.emit('state', this.snapshot());
  }

  toggleMute() {
    this.audio.muted = !this.audio.muted;
    this.emit('state', this.snapshot());
  }

  toggleShuffle() {
    const current = this.current;
    if (!this.shuffle) {
      this.originalQueue = [...this.queue];
      const rest = this.queue.filter((track) => !sameTrack(track, current));
      this.queue = current ? [current, ...shuffled(rest)] : shuffled(this.queue);
      this.shuffle = true;
      this.index = current ? 0 : Math.max(0, this.index);
    } else {
      const base = this.originalQueue.length ? this.originalQueue : this.queue;
      this.queue = [...base];
      this.shuffle = false;
      this.index = current ? Math.max(0, this.queue.findIndex((track) => sameTrack(track, current))) : Math.max(0, this.index);
    }
    this.emit('queue', this.snapshot());
    this.emit('state', this.snapshot());
  }

  cycleRepeat() {
    this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
    this.emit('state', this.snapshot());
  }

  append(tracks) {
    const seen = new Set(this.queue.map((track) => track.id));
    const add = (tracks || []).filter((track) => track?.id && !seen.has(track.id) && seen.add(track.id));
    if (!add.length) return 0;
    this.queue.push(...add);
    this.originalQueue.push(...add);
    this.emit('queue', this.snapshot());
    return add.length;
  }

  removeAt(index) {
    if (index < 0 || index >= this.queue.length) return;
    const removed = this.queue[index];
    const wasCurrent = index === this.index;
    const wasPlaying = this.playing;

    this.queue.splice(index, 1);
    this.originalQueue = this.originalQueue.filter((track) => track.id !== removed.id);

    if (!this.queue.length) {
      this.clear();
      return;
    }

    if (wasCurrent) {
      this.index = Math.min(index, this.queue.length - 1);
      this.load(this.current, wasPlaying, 0);
    } else if (index < this.index) {
      this.index -= 1;
    }

    this.emit('queue', this.snapshot());
    this.emit('state', this.snapshot());
  }

  clear() {
    this.pause();
    this.queue = [];
    this.originalQueue = [];
    this.index = -1;
    this.source = null;
    this.pendingSeek = 0;
    this.preview = false;
    this.audio.removeAttribute('src');
    this.audio.load();
    this.emit('queue', this.snapshot());
    this.emit('state', this.snapshot());
    this.emit('track', this.snapshot());
  }
}
