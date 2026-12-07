const instances = [
  'https://cobalt-api.kwiatekmiki.com',
  'https://api.cobalt.best',
  'https://cobalt-backend.canine.tools',
  'https://api.dl.ixhby.dev',
  'https://cobalt.255x.ru',
  'https://api.cobalt.tools',
  'https://cobalt-api.ayo.tf',
  'https://co.wuk.sh',
];

await Promise.all(instances.map(async (base) => {
  try {
    const res = await fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=KIRoBF8psWk', downloadMode: 'audio', audioFormat: 'mp3' }),
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    console.log(base, res.status, text.slice(0, 220).replace(/\s+/g, ' '));
  } catch (error) {
    console.log(base, 'ERR', error.message);
  }
}));
