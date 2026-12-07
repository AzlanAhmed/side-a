const id = 'KIRoBF8psWk';

async function listPiped() {
  try {
    const res = await fetch('https://piped-instances.kavin.rocks/', { signal: AbortSignal.timeout(15000) });
    const data = await res.json();
    return (Array.isArray(data) ? data : []).map((entry) => entry.api_url).filter(Boolean).slice(0, 10);
  } catch (error) {
    console.log('piped list ERR', error.message);
    return ['https://pipedapi.kavin.rocks', 'https://pipedapi.reallyaweso.me', 'https://api.piped.private.coffee', 'https://pipedapi.drgns.space'];
  }
}

async function listInvidious() {
  try {
    const res = await fetch('https://api.invidious.io/instances.json?sort_by=health', { signal: AbortSignal.timeout(15000) });
    const data = await res.json();
    return data
      .filter(([, info]) => info?.type === 'https' && info?.api !== false)
      .map(([host]) => `https://${host}`)
      .slice(0, 12);
  } catch (error) {
    console.log('invidious list ERR', error.message);
    return ['https://yewtu.be', 'https://inv.nadeko.net', 'https://invidious.nerdvpn.de', 'https://iv.melmac.space'];
  }
}

const [piped, invidious] = await Promise.all([listPiped(), listInvidious()]);
console.log('piped candidates', piped);
console.log('invidious candidates', invidious);

const jobs = [
  ...piped.map((base) => ({ name: `piped ${base}`, url: `${base}/streams/${id}` })),
  ...invidious.map((base) => ({ name: `inv ${base}`, url: `${base}/api/v1/videos/${id}` })),
];

await Promise.all(jobs.map(async ({ name, url }) => {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { Accept: 'application/json' } });
    const text = await res.text();
    let summary = `HTTP ${res.status}`;
    try {
      const data = JSON.parse(text);
      if (data.audioStreams) summary += ` audioStreams=${data.audioStreams.length} first=${data.audioStreams[0]?.url?.slice(0, 40)}`;
      else if (data.adaptiveFormats) summary += ` adaptive=${data.adaptiveFormats.length} status=${data.playabilityStatus?.status}`;
      else if (data.error) summary += ` error=${String(data.error).slice(0, 80)}`;
    } catch {
      summary += ` non-json ${text.slice(0, 80).replace(/\s+/g, ' ')}`;
    }
    console.log(name, summary);
  } catch (error) {
    console.log(name, 'ERR', error.message);
  }
}));
