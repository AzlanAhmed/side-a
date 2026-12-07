const queries = [
  ['Call Out My Name', 'The Weeknd'],
  ['Starboy', 'The Weeknd'],
  ['Kesariya', 'Pritam'],
];

for (const [title, artist] of queries) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(`${title} ${artist}`)}&entity=song&limit=5&country=US`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const data = await res.json();
    console.log(`\n== ${title} (${res.status})`);
    for (const item of data.results || []) {
      console.log(`${item.trackName} | ${item.artistName} | ${Math.round(item.trackTimeMillis / 1000)}s | ${item.previewUrl}`);
    }
  } catch (error) {
    console.log(title, 'ERR', error.message);
  }
}
