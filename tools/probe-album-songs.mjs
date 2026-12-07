const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const headers = { 'User-Agent': UA, Referer: 'https://www.jiosaavn.com/' };

async function call(params) {
  const url = new URL('https://www.jiosaavn.com/api.php');
  for (const [k, v] of Object.entries({ _format: 'json', _marker: '0', api_version: '4', ctx: 'web6dot0', ...params })) url.searchParams.set(k, v);
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { raw: text.slice(0, 100) }; }
}

for (const [albumQuery, songTitle] of [
  ['After Hours', 'Blinding Lights'],
  ['Divide', 'Shape of You'],
  ['Short n Sweet', 'Espresso'],
  ['My Dear Melancholy', 'Call Out My Name'],
  ['Starboy', 'Starboy'],
]) {
  console.log(`\n### ${albumQuery} / ${songTitle}`);
  const albums = await call({ __call: 'search.getAlbumResults', q: albumQuery, n: '6', p: '1' });
  const list = albums?.results || [];
  console.log('albums:', list.map((a) => `${a.title} | ${a.subtitle} | ${a.id}`).join(' ;; ') || 'none');
  for (const album of list.slice(0, 3)) {
    const details = await call({ __call: 'content.getAlbumDetails', albumid: album.id });
    const songs = details?.songs || [];
    const hit = songs.find((s) => String(s.title).toLowerCase().includes(songTitle.toLowerCase().split(' ')[0]));
    console.log(`  album ${album.title}: ${songs.length} songs`, hit ? `| HIT ${hit.title} | ${hit.more_info?.duration}` : '| no hit');
  }
}
