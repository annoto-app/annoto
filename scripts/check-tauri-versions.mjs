// `tauri build` refuses to run when an npm package and its Rust crate differ in major.minor
// (@tauri-apps/api ↔ tauri, @tauri-apps/plugin-x ↔ tauri-plugin-x). Dependabot updates npm and cargo
// in separate pull requests, and CI builds with plain cargo, so this catches a half-done pair before
// a release does. Usage: node scripts/check-tauri-versions.mjs (from the repository root).
import { readFileSync } from 'node:fs';

const npmPackages = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages;
const crates = new Map(
  [...readFileSync('src-tauri/Cargo.lock', 'utf8').matchAll(/^name = "(tauri(?:-plugin-[\w-]+)?)"\nversion = "([^"]+)"/gm)]
    .map(([, name, version]) => [name, version]),
);
const majorMinor = (version) => version.split('.').slice(0, 2).join('.');

const mismatches = Object.entries(npmPackages)
  .filter(([path]) => /^node_modules\/@tauri-apps\/(api|plugin-[\w-]+)$/.test(path))
  .map(([path, { version }]) => {
    const pkg = path.slice('node_modules/'.length);
    const crate = pkg === '@tauri-apps/api' ? 'tauri' : `tauri-${pkg.split('/')[1]}`;
    return { pkg, version, crate, crateVersion: crates.get(crate) };
  })
  .filter(({ version, crateVersion }) => crateVersion && majorMinor(version) !== majorMinor(crateVersion));

for (const m of mismatches) {
  console.error(`${m.pkg} ${m.version} and ${m.crate} ${m.crateVersion} need the same major.minor: update both together.`);
}
if (mismatches.length > 0) process.exit(1);
console.log('Tauri npm packages match their Rust crates.');
