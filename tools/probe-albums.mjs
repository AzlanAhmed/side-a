const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const headers = { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', Referer: 'https://www.jiosaavn.com/' };

async function call(params) {
  const url = new URL('https://www.jiosaavn.com/api.php');
  for (const [key, value] of Object.entries({ _format: 'json', _marker: '0', api_version: '4', ctx: 'web6dot0', ...params })) {
    url.searchParams.set(key, value);
  }
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { raw: text.slice(0, 200) }; }
}

const albums = await call({ __call: 'search.getAlbumResults', q: 'My Dear Melancholy The Weeknd', n: '10', p: '1' });
console.log('albums', JSON.stringify(albums?.results?.map((a) => ({ id: a.id, title: a.title, subtitle: a.subtitle, more: a.more_info?.artistMap?.primary_artists?.map((x) => x.name) })), null, 1));

for (const album of albums?.results || []) {
  const details = await call({ __call: 'content.getAlbumDetails', albumid: album.id });
  console.log('\nALBUM', album.title, album.id, 'songs:', details?.songs?.length);
  for (const song of details?.songs || []) {
    console.log(' -', song.title, '|', song.more_info?.duration, '|', Boolean(song.more_info?.encrypted_media_url));
  }
}
