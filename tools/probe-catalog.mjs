const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

async function search(q, n = 12, p = 1) {
  const url = new URL('https://www.jiosaavn.com/api.php');
  for (const [k, v] of Object.entries({ __call: 'search.getResults', q, _format: 'json', _marker: '0', api_version: '4', ctx: 'web6dot0', n: String(n), p: String(p) })) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { 'User-Agent': UA, Referer: 'https://www.jiosaavn.com/' }, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  try { return JSON.parse(text)?.results || []; } catch { return []; }
}

for (const q of ['Shape of You', 'Kesariya', 'Starboy', 'Espresso', 'Blinding Lights']) {
  const results = await search(q, 50, 1);
  console.log(`\n== ${q}: ${results.length}`);
  console.log(results.slice(0, 12).map((s) => `${s.title} | ${s.subtitle} | ${s.more_info?.duration}`).join('\n'));
  const official = results.filter((s) => /ed sheeran|pritam|the weeknd|sabrina|arjan|pritam/i.test(s.subtitle || ''));
  console.log('-- likely official:', official.slice(0, 5).map((s) => `${s.title} | ${s.subtitle}`).join(' ;; ') || 'none');
}
