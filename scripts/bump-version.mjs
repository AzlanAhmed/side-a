#!/usr/bin/env node
/**
 * Bump Side A's version (source of truth: package.json) and sync it to the
 * Android app. Usage:
 *   node scripts/bump-version.mjs patch|minor|major
 *   node scripts/bump-version.mjs 1.2.3
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgPath = path.join(root, 'package.json');
const lockPath = path.join(root, 'package-lock.json');
const gradlePath = path.join(root, 'android', 'app', 'build.gradle');
const runtimeConfigPath = path.join(root, 'public', 'js', 'runtime-config.js');

function parse(v) {
  const m = String(v).trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) throw new Error(`Invalid version "${v}" (expected x.y.z)`);
  return { major: +m[1], minor: +m[2], patch: +m[3] };
}

function format(v) {
  return `${v.major}.${v.minor}.${v.patch}`;
}

function code(v) {
  // Monotonic integer for Android versionCode. Supports up to 214.74.83647 in theory;
  // we reserve two digits per segment (0-99) which is plenty for this app.
  return v.major * 10000 + v.minor * 100 + v.patch;
}

function bump(current, arg) {
  if (/^\d+\.\d+\.\d+$/.test(arg)) return parse(arg);
  const v = { ...current };
  if (arg === 'major') { v.major += 1; v.minor = 0; v.patch = 0; }
  else if (arg === 'minor') { v.minor += 1; v.patch = 0; }
  else if (arg === 'patch') { v.patch += 1; }
  else throw new Error(`Use patch, minor, major, or an explicit x.y.z version (got "${arg}")`);
  return v;
}

async function replace(file, pairs) {
  let text = await readFile(file, 'utf8');
  for (const [pattern, replacement] of pairs) {
    const next = text.replace(pattern, replacement);
    if (next === text) throw new Error(`Pattern not found in ${path.relative(root, file)}: ${pattern}`);
    text = next;
  }
  await writeFile(file, text);
}

const arg = process.argv[2] || 'patch';
const pkg = JSON.parse(await readFile(pkgPath, 'utf8'));
const current = parse(pkg.version || '1.0.0');
const next = bump(current, arg);
const nextVersion = format(next);
const nextCode = code(next);

pkg.version = nextVersion;
await writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

try {
  const lock = JSON.parse(await readFile(lockPath, 'utf8'));
  lock.version = nextVersion;
  if (lock.packages?.['']) lock.packages[''].version = nextVersion;
  await writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

await replace(gradlePath, [
  [/versionCode\s+\d+/, `versionCode ${nextCode}`],
  [/versionName\s+"[^"]+"/, `versionName "${nextVersion}"`],
]);

await replace(runtimeConfigPath, [
  [/__SIDEA_APP_VERSION__\s*=\s*'[^']+'/, `__SIDEA_APP_VERSION__ = '${nextVersion}'`],
]);

console.log(`version ${format(current)} -> ${nextVersion} (versionCode ${nextCode})`);
