const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const variants = [
  { name: 'web6dot0', ctx: 'web6dot0', api_version: '4' },
  { name: 'web', ctx: 'web', api_version: '4' },
  { name: 'android', ctx: 'android', api_version: '3' },
  { name: 'ios', ctx: 'ios', api_version: '3' },
  { name: 'tv', ctx: 'tv', api_version: '3' },
];

for (const variant of variants) {
  for (const q of ['Blinding Lights', 'Shape of You']) {
    const url = new URL('https://www.jiosaavn.com/api.php');
    for (const [k, v] of Object.entries({ __call: 'search.getResults', q, _format: 'json', _marker: '0', api_version: variant.api_version, ctx: variant.ctx, n: '20', p: '1' })) url.searchParams.set(k, v);
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Referer: 'https://www.jiosaavn.com/' }, signal: AbortSignal.timeout(15000) });
      const data = JSON.parse(await res.text());
      const results = data?.results || [];
      const official = results.filter((s) => /the weeknd|ed sheeran/i.test(s.subtitle || ''));
      console.log(`${variant.name} ${q}: ${results.length} results | official ${official.length}`, official.slice(0, 3).map((s) => `${s.title} (${s.more_info?.duration})`).join(', '));
    } catch (error) {
      console.log(`${variant.name} ${q}: ERR ${error.message}`);
    }
  }
}
