// npm run apk -- https://your-app.vercel.app   -> signed APK (install by hand / testing)
// npm run aab                                  -> signed Android App Bundle for Google Play (Play only takes .aab)
// Builds the Trusted Web Activity for that host and puts it in release/BN-Kapital-<version>.apk|.aab
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const aab = process.env.npm_lifecycle_event === 'aab' || process.argv.includes('--aab');
const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
const arg2 = arg ?? 'https://kapital.biznimerik.com';
const host = arg2.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) { console.error(`Not a valid host: ${arg2}`); process.exit(1); }

const android = path.join(root, 'android');
if (!fs.existsSync(path.join(android, 'keystore.properties'))) { console.error('android/keystore.properties is missing (signing key). See README > Android.'); process.exit(1); }
const task = aab ? 'bundleRelease' : 'assembleRelease';
console.log(`Building ${aab ? 'AAB' : 'APK'} for https://${host}/ ...`);
// cmd.exe breaks on paths with spaces: run the wrapper by relative name from inside android/
if (process.platform === 'win32') execFileSync('cmd.exe', ['/d', '/c', '.\\gradlew.bat', task, `-PtwaHost=${host}`, '--console=plain', '-q'], { cwd: android, stdio: 'inherit' });
else execFileSync('./gradlew', [task, `-PtwaHost=${host}`, '--console=plain', '-q'], { cwd: android, stdio: 'inherit' });

const gradle = fs.readFileSync(path.join(android, 'app', 'build.gradle'), 'utf8');
const version = /versionName '([^']+)'/.exec(gradle)?.[1] ?? '1.0.0';
fs.mkdirSync(path.join(root, 'release'), { recursive: true });
const code = /versionCode (\d+)/.exec(gradle)?.[1] ?? '1';
const out = path.join(root, 'release', `BN-Kapital-${version}${aab ? `-${code}.aab` : '.apk'}`);
fs.copyFileSync(aab ? path.join(android, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab')
                    : path.join(android, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'), out);
const links = JSON.parse(fs.readFileSync(path.join(root, 'public', '.well-known', 'assetlinks.json'), 'utf8'));
console.log(`\n${aab ? 'AAB' : 'APK'} ready: ${out}`);
console.log(`Checklist: https://${host}/.well-known/assetlinks.json must be online (fingerprints ${links[0].target.sha256_cert_fingerprints.map((f) => f.slice(0, 11) + "...").join(", ")}),`);
console.log('otherwise Android shows an address bar at the top of the app.');
if (aab) console.log('Google Play re-signs the app: add the "App signing key" SHA-256 from Play Console (Test and release > App integrity) to public/.well-known/assetlinks.json, then redeploy.');
if (aab) console.log('Next upload to Play: raise versionCode (and versionName) in android/app/build.gradle first.');
