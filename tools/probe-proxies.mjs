const apiUrl = 'https://www.jiosaavn.com/api.php?__call=search.getResults&q=Call%20Out%20My%20Name&_format=json&_marker=0&api_version=4&ctx=web6dot0&n=10&p=1';

const targets = [
  ['allorigins', `https://api.allorigins.win/raw?url=${encodeURIComponent(apiUrl)}`],
  ['corsproxy', `https://corsproxy.io/?url=${encodeURIComponent(apiUrl)}`],
  ['codetabs', `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(apiUrl)}`],
  ['saavn.dev', 'https://saavn.dev/api/search/songs?query=Call%20Out%20My%20Name&limit=5'],
  ['privatecvc2', 'https://jiosaavn-api-privatecvc2.vercel.app/search/songs?query=Call%20Out%20My%20Name&limit=5'],
  ['harsh-patel', 'https://jiosaavn-api-2-harsh-patel.vercel.app/search/songs?query=Call%20Out%20My%20Name&limit=5'],
];

await Promise.all(targets.map(async ([name, url]) => {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json,text/plain,*/*' },
      signal: AbortSignal.timeout(25000),
    });
    const text = await res.text();
    let summary = `HTTP ${res.status} ${text.slice(0, 90).replace(/\s+/g, ' ')}`;
    try {
      const data = JSON.parse(text);
      const items = data?.results || data?.data?.results || data?.data || [];
      if (Array.isArray(items)) {
        summary = `HTTP ${res.status} items=${items.length} :: ${items.slice(0, 4).map((song) => `${song.title || song.name} | ${song.subtitle || (song.artists?.primary || []).map((a) => a.name).join(', ')}`).join(' ;; ')}`;
      }
    } catch { /* raw */ }
    console.log(name, summary);
  } catch (error) {
    console.log(name, 'ERR', error.message);
  }
}));
