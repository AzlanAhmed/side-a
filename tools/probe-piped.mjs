const targets = [
  ['piped.kavin.rocks', 'https://pipedapi.kavin.rocks/streams/KIRoBF8psWk'],
  ['piped.adminforge', 'https://pipedapi.adminforge.de/streams/KIRoBF8psWk'],
  ['piped.leptons', 'https://pipedapi.leptons.xyz/streams/KIRoBF8psWk'],
  ['invidious.nerdvpn', 'https://inv.nerdvpn.de/api/v1/videos/KIRoBF8psWk'],
  ['invidious.f5', 'https://invidious.f5.si/api/v1/videos/KIRoBF8psWk'],
  ['invidious.privacyredirect', 'https://invidious.privacyredirect.com/api/v1/videos/KIRoBF8psWk'],
  ['cobalt', 'https://api.cobalt.tools/api/json'],
];

for (const [name, url] of targets) {
  if (name === 'cobalt') continue;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    const text = await res.text();
    let summary = text.slice(0, 220).replace(/\s+/g, ' ');
    try {
      const data = JSON.parse(text);
      if (data.audioStreams) summary = `audioStreams ${data.audioStreams.length}`;
      else if (data.adaptiveFormats) summary = `adaptive ${data.adaptiveFormats.length}, status ${data.playabilityStatus?.status}`;
      else if (data.error) summary = `error ${data.error}`;
    } catch {}
    console.log(name, res.status, summary);
  } catch (error) {
    console.log(name, 'ERR', error.message);
  }
}
