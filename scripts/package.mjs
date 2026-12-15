import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const manifestVersion = JSON.parse(readFileSync('manifest.json', 'utf8')).version;
const packageVersion = JSON.parse(readFileSync('package.json', 'utf8')).version;
if (manifestVersion !== packageVersion) {
  throw new Error(`Version mismatch: manifest.json (${manifestVersion}) !== package.json (${packageVersion})`);
}

const nameBase = `PolarisView-${manifestVersion}`;
const folder = `output/${nameBase}`;
const zipPath = `${folder}.zip`;
const shaPath = `${zipPath}.sha256`;

rmSync(folder, { recursive: true, force: true });
rmSync(zipPath, { force: true });
rmSync(shaPath, { force: true });
mkdirSync(folder, { recursive: true });

for (const name of [
  'js', 'css', 'styles', 'icons',
  'index.html', 'background.js', 'manifest.json', 'echarts.min.js',
  'data-workspace.html', 'experiment-tools.html', 'manual.html', 'spectralab.html',
  'Pol.txt', 'THIRD_PARTY_NOTICES.md'
]) {
  cpSync(name, `${folder}/${name}`, { recursive: true });
}

execFileSync('python', ['-c', 'import shutil,sys;shutil.make_archive(sys.argv[1],"zip",sys.argv[1])', folder]);
const digest = createHash('sha256').update(readFileSync(zipPath)).digest('hex').toUpperCase();
writeFileSync(shaPath, `${digest}  ${nameBase}.zip\n`, 'utf8');
console.log(`Packaged ${zipPath} (SHA-256: ${digest})`);
