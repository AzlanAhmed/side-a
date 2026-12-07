# Side A

An album-first music streaming app with a warm, editorial "liner notes" look. Search the
catalogue, play records, follow the queue, read synced lyrics, and keep a local library —
all from the browser. Installable as a PWA on desktop and phone.

![Side A](public/icons/icon-512.png)

## Run it (web / desktop)

```bash
cd side-a
npm install
npm start
```

Open <http://localhost:3000>.

For development with automatic restarts:

```bash
npm run dev
```

Node 20 or newer is required.

## Android app (Capacitor + GitHub Actions)

Side A is also packaged as a native Android app. The Android build bundles the web UI
and runs the Side A music engine locally on the device (via the Capacitor Node.js
runtime), so playback/search/lyrics work inside the app.

### Download / install

- **APK builds** are produced by GitHub Actions on every push and on version tags.
- Open the repository's **Actions** tab, pick the latest successful *Android Release*
  run, and download the `Side-A-vX.Y.Z-debug` artifact (an installable debug APK).
- Tagged releases (`v*`) also attach the APK to the **Releases** page.

> The APK is debug-signed for easy sideloading. On Android, allow installing unknown
> apps for your browser/files app, then open the APK.

### Build locally (optional)

Requirements: Node 20+, JDK 21, Android SDK (platform 36, build-tools 36, CMake 3.22.1,
NDK 27.3.13750724).

```powershell
npm install
npm run android:apk
```

The APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

### Version system (used for every requested change)

`package.json` is the version source of truth. The bump script syncs the version to the
Android `versionName`/`versionCode` (`android/app/build.gradle`) and to the app's runtime
config (`public/js/runtime-config.js`).

```bash
npm run version:patch   # 1.0.0 -> 1.0.1 (bugfix / small change)
npm run version:minor   # 1.0.0 -> 1.1.0 (feature)
npm run version:major   # 1.0.0 -> 2.0.0 (breaking)
npm run version:set -- 1.2.3   # explicit version
```

**When you request a change:** bump the version, commit, and push. Pushing a `vX.Y.Z`
tag (or running the workflow manually with a bump value) builds and publishes a GitHub
Release with the APK.

```bash
npm run version:patch
git add -A && git commit -m "feat: your change (vX.Y.Z)"
git tag vX.Y.Z
git push origin main --tags
```

### In-app updates

The installed Android app asks GitHub for the latest published release
(`AzlanAhmed/side-a`) whenever it opens. If it is newer than the running app version, a
prompt shows the new version number and its changelog, with **Update now** (opens the
release APK) and **Later** (dismisses until the next launch). The check only runs in the
native app — the website does not show it — and stays silent when offline, rate limited,
or already up to date.

### Configuration

| Variable       | Default | What it does                                                        |
| -------------- | ------- | ------------------------------------------------------------------- |
| `PORT`         | `3000`  | HTTP port.                                                          |
| `REGION`       | `PK`    | Storefront/catalogue region for YouTube Music and Apple previews.   |
| `AUDIO_SOURCE` | `saavn` | `saavn` tries JioSaavn first; `youtube` tries YouTube first.        |

The default storefront is **Pakistan** (`PK`), which shapes both the YouTube Music
browse/search catalogue and the Apple preview lookup. To use another storefront:

```powershell
$env:REGION = "IN"; npm start
```

`REGION` accepts the usual two-letter storefront codes (`PK`, `IN`, `US`, `GB`, …).
Apple previews search the chosen storefront first and fall back to the US store only
when there is no confident match, so a missing regional release does not lose the
preview entirely. `GET /api/health` reports the active region.

```powershell
$env:PORT = "4000"; npm start
```

## What it does

- **Catalogue search** across songs, albums, artists and playlists, with live suggestions.
- **Album pages** that split a record into Side A and Side B, with liner notes and credits.
- **Full transport** — play, pause, next, previous, seek, volume, mute, queue, shuffle,
  repeat all/one.
- **Queue drawer** with jump-to-track and remove.
- **Synced lyrics** from LRCLIB with the current line highlighted, plus plain-text fallback.
- **Likes and a local library** for songs, albums and artists.
- **Local playlists** you can create, rename, add to and delete.
- **Recently played** history and a home screen built from your listening.
- **Radio / up-next** when a queue reaches its end.
- **Now-playing overlay** with artwork, lyrics, queue and details.
- **Media Session integration** so hardware media keys and lock-screen controls work.
- **Light and dark themes**, persisted between visits.
- **Installable PWA** with an offline app shell.

All personal data (likes, playlists, history, settings) lives in `localStorage`. There is no
account system and nothing is sent anywhere except catalogue and audio requests.

## How audio is resolved

The catalogue itself comes from YouTube Music through `youtubei.js`. Playback is resolved
per track, in this order by default:

1. **JioSaavn** — full-length, usually 320 kbps, best match for mainstream and Indian music.
2. **YouTube** — full-length when the network allows it. The server checks that the stream is
   readable from start to finish before using it, so a half-playable stream cannot stall a
   track; it falls through instead.
3. **Apple Music preview** — a 30-second preview used only as a last resort.

Tracks that fall back to a preview are labelled **30s preview** in the player and now-playing
screen, and the app explains why the first time it happens.

Matching is deliberately strict: title, artist and duration all count. A karaoke, cover,
slowed/reverb or nightcore version will not be substituted for the real recording. If no
trustworthy match exists, the track falls through to the next provider.

### Why YouTube is not always used

YouTube blocks anonymous playback from many networks with
`Sign in to confirm you're not a bot`. Some networks only serve the first megabyte of a
stream, which would cut out around the one-minute mark. The server proves a YouTube stream is
readable end to end before using it and skips YouTube for a while after a failure. On a
network where full anonymous playback works, set `AUDIO_SOURCE=youtube` to try it first.
Otherwise JioSaavn is the default, with the Apple preview as the last resort.

## Project layout

```
side-a/
├─ server.js              Express server, catalogue + audio resolvers
├─ public/
│  ├─ index.html          App shell and SVG icon sprite
│  ├─ manifest.webmanifest
│  ├─ sw.js               Offline app-shell service worker
│  ├─ css/app.css         Design system and layouts
│  ├─ js/api.js           Fetch client and formatters
│  ├─ js/store.js         Likes, playlists, history, settings
│  ├─ js/player.js        Queue and transport
│  └─ js/app.js           Hash router, views, actions, lyrics
└─ tools/                 Maintenance and diagnostic scripts
```

### API

| Endpoint               | Purpose                                      |
| ---------------------- | -------------------------------------------- |
| `GET /api/health`      | Liveness check.                              |
| `GET /api/home`        | Home shelves.                                |
| `GET /api/search?q=`   | Songs, albums, artists, playlists.           |
| `GET /api/suggestions?q=` | Search suggestions.                       |
| `GET /api/album/:id`   | Album metadata and track list.               |
| `GET /api/playlist/:id`| Playlist metadata and tracks.                |
| `GET /api/artist/:id`  | Artist profile, top songs and shelves.       |
| `GET /api/upnext/:id`  | Related tracks for radio.                    |
| `GET /api/lyrics/:id`  | Synced or plain lyrics with a source label.  |
| `GET /api/audio/:id`   | Range-aware audio proxy with provider headers.|

Useful diagnostic scripts:

```bash
node tools/probe-audio.mjs      # provider, status, match and preview for sample tracks
node tools/wait-health.mjs      # wait for the server to answer
```

## Limitations

- Playback quality and availability depend on public providers. Some releases are not in the
  JioSaavn catalogue in every region; those show a 30-second Apple preview instead.
- YouTube playback may require a signed-in context on some networks. Catalogue browsing and
  lyrics still work without it.
- Lyrics depend on LRCLIB/YouTube Music coverage. Instrumentals and very new releases may not
  have any.
- Library data is per-browser and per-device. Clearing site data removes it.
- The service worker caches the app shell for offline use, but audio and catalogue requests
  still need a connection.
- This is a personal project for listening to music you have access to; respect the terms of
  the upstream providers.

## Credits

Design and code by Side A. Built with Express, `youtubei.js`, and the open LRCLIB lyrics
database. Typefaces: Inter and JetBrains Mono. The glass materials switch themselves off on
low-memory devices, when data saver is on, or when the system asks for reduced motion.
