const started = Date.now();
for (let attempt = 0; attempt < 40; attempt += 1) {
  try {
    const res = await fetch('http://127.0.0.1:3000/api/health', { signal: AbortSignal.timeout(2000) });
    console.log('up after', Date.now() - started, 'ms', res.status, await res.text());
    process.exit(0);
  } catch (error) {
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
console.log('never came up');
process.exit(1);
