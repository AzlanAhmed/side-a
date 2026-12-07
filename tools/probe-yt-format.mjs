import { Innertube } from 'youtubei.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const yt = await Innertube.create({ lang: 'en', location: 'US', retrieve_player: true });
const id = 'ZtEtKXhhtS4';

for (const clientType of ['IOS', 'ANDROID_VR', 'ANDROID', 'WEB']) {
  try {
    const info = await yt.getInfo(id, { client: clientType });
    console.log(clientType, 'status', info.playability_status?.status, info.playability_status?.reason || '');
    const format = info.chooseFormat({ type: 'audio', quality: 'best' });
    console.log('  format', format?.mime_type, 'len', format?.content_length, 'itag', format?.itag);
    if (!format?.url) continue;
    for (const range of [null, 'bytes=0-1', 'bytes=0-', 'bytes=0-4194303', 'bytes=0-2047']) {
      const headers = { 'User-Agent': UA, 'Accept-Encoding': 'identity', Accept: '*/*' };
      if (range) headers.Range = range;
      try {
        const r = await fetch(format.url, { headers, signal: AbortSignal.timeout(15000) });
        console.log('   range', range, '=>', r.status, r.headers.get('content-type'), r.headers.get('content-range'), r.headers.get('content-length'));
        try { await r.body?.cancel?.(); } catch {}
      } catch (e) { console.log('   range', range, 'ERR', e.message); }
    }
  } catch (e) {
    console.log(clientType, 'ERR', e.message);
  }
}
