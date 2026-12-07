import { Innertube } from 'youtubei.js';

const yt = await Innertube.create({ lang: 'en', location: 'US', retrieve_player: true });
const id = 'KIRoBF8psWk';
for (const client of ['IOS', 'ANDROID_VR', 'ANDROID', 'WEB', 'WEB_REMIX', 'TV', 'MWEB']) {
  try {
    const info = await yt.getInfo(id, { client });
    const status = info.playability_status?.status;
    let formats = 0;
    try { formats = info.streaming_data?.adaptive_formats?.length || 0; } catch {}
    console.log(client, '=>', status, '|', info.playability_status?.reason || '', '| formats', formats);
  } catch (error) {
    console.log(client, '=> ERR', error.message);
  }
}
