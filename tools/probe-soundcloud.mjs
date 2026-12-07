const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

async function getClientId() {
  const res = await fetch('https://soundcloud.com/', {
    headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
    signal: AbortSignal.timeout(20000),
  });
  const html = await res.text();
  const scripts = [...html.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
  console.log('html', res.status, 'scripts', scripts.length);
  for (const src of scripts.reverse()) {
    try {
      const js = await (await fetch(src, { signal: AbortSignal.timeout(20000) })).text();
      const match = js.match(/client_id:"([a-zA-Z0-9]{32})"/) || js.match(/client_id=([a-zA-Z0-9]{32})/);
      if (match) return match[1];
    } catch { /* next */ }
  }
  return null;
}

const clientId = await getClientId();
console.log('client_id', clientId);
if (!clientId) process.exit(1);

const query = 'Call Out My Name The Weeknd';
const res = await fetch(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&client_id=${clientId}&limit=10`, {
  headers: { 'User-Agent': UA, Accept: 'application/json' },
  signal: AbortSignal.timeout(20000),
});
console.log('search', res.status);
const data = await res.json();
for (const track of data.collection || []) {
  console.log(JSON.stringify({
    id: track.id,
    title: track.title,
    user: track.user?.username,
    duration: Math.round((track.duration || 0) / 1000),
    streamable: track.streamable,
    policy: track.policy,
    access: track.access,
    transcodings: track.media?.transcodings?.map((t) => `${t.format?.protocol}/${t.preset}`).join(','),
  }));
}

const first = (data.collection || []).find((track) => track.streamable && track.media?.transcodings?.length);
if (first) {
  const progressive = first.media.transcodings.find((t) => t.format?.protocol === 'progressive') || first.media.transcodings[0];
  const streamRes = await fetch(`${progressive.url}?client_id=${clientId}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  console.log('transcoding', streamRes.status, (await streamRes.text()).slice(0, 200));
}
