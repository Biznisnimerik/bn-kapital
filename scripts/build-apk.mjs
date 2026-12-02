// npm run apk -- https://your-app.vercel.app
// Builds the signed Android APK (Trusted Web Activity) for that host and puts it in release/BN-Kapital-<version>.apk
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = process.argv[2];
if (!arg) { console.error('Usage: npm run apk -- https://your-app.vercel.app'); process.exit(1); }
const host = arg.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) { console.error(`Not a valid host: ${arg}`); process.exit(1); }

const android = path.join(root, 'android');
if (!fs.existsSync(path.join(android, 'keystore.properties'))) { console.error('android/keystore.properties is missing (signing key). See README > Android.'); process.exit(1); }
console.log(`Building APK for https://${host}/ ...`);
// cmd.exe breaks on paths with spaces: run the wrapper by relative name from inside android/
if (process.platform === 'win32') execFileSync('cmd.exe', ['/d', '/c', '.\\gradlew.bat', 'assembleRelease', `-PtwaHost=${host}`, '--console=plain', '-q'], { cwd: android, stdio: 'inherit' });
else execFileSync('./gradlew', ['assembleRelease', `-PtwaHost=${host}`, '--console=plain', '-q'], { cwd: android, stdio: 'inherit' });

const gradle = fs.readFileSync(path.join(android, 'app', 'build.gradle'), 'utf8');
const version = /versionName '([^']+)'/.exec(gradle)?.[1] ?? '1.0.0';
fs.mkdirSync(path.join(root, 'release'), { recursive: true });
const out = path.join(root, 'release', `BN-Kapital-${version}.apk`);
fs.copyFileSync(path.join(android, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'), out);
const links = JSON.parse(fs.readFileSync(path.join(root, 'public', '.well-known', 'assetlinks.json'), 'utf8'));
console.log(`\nAPK ready: ${out}`);
console.log(`Checklist: https://${host}/.well-known/assetlinks.json must be online (fingerprint ${links[0].target.sha256_cert_fingerprints[0].slice(0, 11)}...),`);
console.log('otherwise Android shows an address bar at the top of the app.');
