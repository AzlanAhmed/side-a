// Android entry point: run the Side A engine on the device, reachable only
// from the app's WebView on localhost.
process.env.HOST = process.env.HOST || '127.0.0.1';
process.env.PORT = process.env.PORT || '8787';
process.env.REGION = process.env.REGION || 'PK';

console.log('[side-a] starting embedded engine on 127.0.0.1:8787');
await import('./server.js');
