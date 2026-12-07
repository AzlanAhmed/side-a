const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

async function direct(query) {
  const url = new URL('https://www.jiosaavn.com/api.php');
  url.searchParams.set('__call', 'search.getResults');
  url.searchParams.set('q', query);
  url.searchParams.set('_format', 'json');
  url.searchParams.set('_marker', '0');
  url.searchParams.set('api_version', '4');
  url.searchParams.set('ctx', 'web6dot0');
  url.searchParams.set('n', '10');
  url.searchParams.set('p', '1');
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', Referer: 'https://www.jiosaavn.com/' },
    signal: AbortSignal.timeout(15000),
  });
  let data = {};
  try { data = JSON.parse(await res.text()); } catch {}
  return (data?.results || []).map((s) => `${s.title} | ${s.subtitle} | ${s.more_info?.duration}s`);
}

async function plugin(query) {
  const url = `https://saavn.dev/api/search/songs?query=${encodeURIComponent(query)}&limit=6`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  const data = await res.json().catch(() => ({}));
  return (data?.data?.results || []).map((s) => `${s.name} | ${(s.artists?.primary || []).map((a) => a.name).join(', ')} | ${s.duration}s | ${s.downloadUrl?.at(-1)?.quality || ''}`);
}

for (const query of ['Call Out My Name', 'Blinding Lights', 'Kesariya', 'Shape of You']) {
  console.log('\n== direct:', query);
  try { console.log((await direct(query)).join('\n') || '(none)'); } catch (error) { console.log('ERR', error.message); }
  console.log('== saavn.dev:', query);
  try { console.log((await plugin(query)).join('\n') || '(none)'); } catch (error) { console.log('ERR', error.message); }
}
