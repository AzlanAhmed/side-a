const cases = [
  ['KIRoBF8psWk', 'Call Out My Name', 'The Weeknd', 228],
  ['4NRXx6U8ABQ', 'Blinding Lights', 'The Weeknd', 200],
  ['BddP6PYo2gs', 'Kesariya', 'Pritam, Arijit Singh', 268],
];

for (const [id, title, artist, duration] of cases) {
  const url = `http://127.0.0.1:3000/api/audio/${id}?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}&duration=${duration}`;
  const started = Date.now();
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-2047' }, signal: AbortSignal.timeout(60000) });
    const bytes = Buffer.from(await res.arrayBuffer());
    console.log(`\n${title} => ${res.status} in ${Date.now() - started}ms`);
    console.log('  type:', res.headers.get('content-type'), '| range:', res.headers.get('content-range'));
    console.log('  source:', res.headers.get('x-audio-source'), '| preview:', res.headers.get('x-audio-preview'));
    console.log('  match:', decodeURIComponent(res.headers.get('x-audio-match') || ''));
    console.log('  first bytes:', bytes.subarray(0, 12).toString('hex'));
  } catch (error) {
    console.log(`\n${title} => ERR ${error.message} (${Date.now() - started}ms)`);
  }
}
