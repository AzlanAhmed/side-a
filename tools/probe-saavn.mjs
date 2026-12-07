const queries = ['Pasoori', 'Kesariya', 'Call Out My Name', 'Tere Bin'];

for (const q of queries) {
  const u = new URL('https://www.jiosaavn.com/api.php');
  u.searchParams.set('__call', 'search.getResults');
  u.searchParams.set('q', q);
  u.searchParams.set('_format', 'json');
  u.searchParams.set('_marker', '0');
  u.searchParams.set('api_version', '4');
  u.searchParams.set('ctx', 'web6dot0');
  u.searchParams.set('n', '6');
  u.searchParams.set('p', '1');

  const started = Date.now();
  try {
    const r = await fetch(u, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
        Accept: 'application/json, text/plain, */*',
        Referer: 'https://www.jiosaavn.com/',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(20000),
    });
    const d = await r.json();
    console.log(`\n[${q}] status ${r.status} ${Date.now() - started}ms`);
    console.log((d.results || []).slice(0, 5).map((x) => `  ${x.title} — ${x.subtitle || ''} | ${x.more_info?.duration}s`).join('\n'));
  } catch (e) {
    console.log(`[${q}] ERR`, e.name, e.message);
  }
}
