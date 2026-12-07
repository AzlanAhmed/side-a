/* Build the Capacitor web payload and the embedded Node engine. */
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const www = path.join(root, 'mobile', 'www');
const engine = path.join(www, 'nodejs');
const API_BASE = 'http://127.0.0.1:8787';
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));

async function main() {
  console.log('[mobile] cleaning', path.relative(root, www));
  await rm(www, { recursive: true, force: true });

  await mkdir(www, { recursive: true });
  await cp(path.join(root, 'public'), www, { recursive: true });

  await mkdir(engine, { recursive: true });
  await cp(path.join(root, 'public'), path.join(engine, 'public'), { recursive: true });
  await cp(path.join(root, 'server.js'), path.join(engine, 'server.js'));
  await cp(path.join(root, 'mobile', 'nodejs', 'index.js'), path.join(engine, 'index.js'));

  await writeFile(
    path.join(www, 'js', 'runtime-config.js'),
    `/* Android build: the UI is bundled, the engine runs on localhost. */\nglobalThis.__SIDEA_API_BASE__ = '${API_BASE}';\nglobalThis.__SIDEA_APP_VERSION__ = '${version}';\nglobalThis.__SIDEA_UPDATE_REPO__ = 'AzlanAhmed/side-a';\nglobalThis.__SIDEA_NATIVE_APP__ = true;\n`,
  );

  await writeFile(
    path.join(engine, 'package.json'),
    `${JSON.stringify({
      name: 'side-a-engine',
      version,
      private: true,
      type: 'module',
      main: 'index.js',
      dependencies: {
        express: '^4.21.2',
        'youtubei.js': '^18.3.0',
      },
    }, null, 2)}\n`,
  );

  console.log('[mobile] installing engine dependencies');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const install = spawnSync(npm, ['install', '--omit=dev', '--no-audit', '--no-fund'], {
    cwd: engine,
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, npm_config_yes: 'true' },
  });
  if (install.status !== 0) {
    throw new Error(`Engine dependency install failed (${install.status ?? install.error?.message})`);
  }

  console.log('[mobile] ready:', path.relative(root, www));
}

main().catch((error) => {
  console.error('[mobile]', error.message);
  process.exitCode = 1;
});
