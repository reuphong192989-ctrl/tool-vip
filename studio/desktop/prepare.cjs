/**
 * Builds the studio interface and stages what the installer carries: the studio's production dependencies only
 * (no Vite, TypeScript, test tools), installed from its lockfile into desktop/staging.
 */
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const studio = path.join(__dirname, '..');
const staging = path.join(__dirname, 'staging');
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit', shell: true });

run('npm run build', studio);
fs.rmSync(staging, { recursive: true, force: true });
fs.mkdirSync(staging);
for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(studio, f), path.join(staging, f));
run('npm ci --omit=dev --no-audit --no-fund', staging);
console.log('Đã chuẩn bị xong thư mục staging cho bộ cài.');
