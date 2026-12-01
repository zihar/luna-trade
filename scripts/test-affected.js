#!/usr/bin/env node
// Jalankan HANYA spec e2e yang terdampak perubahan (peta kategori: tests/areas.js).
//
//   node scripts/test-affected.js                 # diff terhadap origin/main + perubahan lokal, lalu jalankan
//   node scripts/test-affected.js --list          # cetak daftar spec saja (dipakai CI), tak menjalankan
//   node scripts/test-affected.js --base <ref>    # basis diff lain (mis. branch induk PR bertumpuk)
//   node scripts/test-affected.js -- --workers=4  # argumen setelah `--` diteruskan ke playwright
//
// Keluaran --list: daftar path spec dipisah spasi, "ALL" (suite penuh), atau "NONE" (tak ada e2e).
// Suite PENUH dijalankan workflow Release sebelum go-live — itu yang menangkap bila peta meleset.
const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const { ALWAYS, FULL, SKIP, AREAS } = require(path.join(ROOT, 'tests/areas.js'));

function globRe(g) {
  const re = g.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '\u0001').replace(/\*\*/g, '\u0002').replace(/\*/g, '[^/]*')
    .replace(/\u0001/g, '(?:.*/)?').replace(/\u0002/g, '.*');
  return new RegExp('^' + re + '$');
}
const matches = (file, globs) => globs.some((g) => globRe(g).test(file));
const isSpec = (f) => /^tests\/.*\.spec\.js$/.test(f);

/** semua spec di repo (path relatif) */
function allSpecs() {
  const out = [];
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).forEach((e) => {
    const p = d + '/' + e.name;
    if (e.isDirectory()) { if (e.name !== 'fixtures' && e.name !== 'node_modules') walk(p); } else if (p.endsWith('.spec.js')) out.push(p);
  });
  walk('tests');
  return out.sort();
}

/**
 * Pilih spec untuk daftar file yang berubah.
 * @returns {{mode:'all'|'none'|'some', specs:string[], why:string[]}}
 */
function select(changed, specs = allSpecs()) {
  const why = [];
  const picked = new Set();
  let full = false;
  for (const f of changed) {
    if (matches(f, FULL)) { full = true; why.push(`${f} → inti (suite penuh)`); continue; }
    if (isSpec(f)) { if (fs.existsSync(path.join(ROOT, f))) picked.add(f); why.push(`${f} → spec itu sendiri`); continue; }
    if (matches(f, SKIP)) { why.push(`${f} → tak memengaruhi e2e`); continue; }
    const areas = Object.keys(AREAS).filter((a) => matches(f, AREAS[a].src));
    if (!areas.length) { full = true; why.push(`${f} → tak terpetakan di tests/areas.js (suite penuh)`); continue; }
    why.push(`${f} → ${areas.join(', ')}`);
    areas.forEach((a) => specs.filter((s) => matches(s, AREAS[a].specs)).forEach((s) => picked.add(s)));
  }
  if (full) return { mode: 'all', specs: [], why };
  if (!picked.size) return { mode: 'none', specs: [], why };
  ALWAYS.forEach((s) => picked.add(s));
  return { mode: 'some', specs: [...picked].sort(), why };
}

function changedFiles(base) {
  const sh = (c) => execSync(c, { cwd: ROOT, encoding: 'utf8' }).split('\n').map((s) => s.trim()).filter(Boolean);
  const files = new Set([
    ...sh(`git diff --name-only ${base}...HEAD`),
    ...sh('git diff --name-only HEAD'),                       // belum di-commit (staged + unstaged)
    ...sh('git ls-files --others --exclude-standard'),         // file baru belum di-track
  ]);
  return [...files].sort();
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const dd = argv.indexOf('--');
  const own = dd >= 0 ? argv.slice(0, dd) : argv, pass = dd >= 0 ? argv.slice(dd + 1) : [];
  const bi = own.indexOf('--base');
  const base = bi >= 0 ? own[bi + 1] : 'origin/main';
  const res = select(changedFiles(base));
  if (own.includes('--list')) {
    process.stdout.write(res.mode === 'all' ? 'ALL' : res.mode === 'none' ? 'NONE' : res.specs.join(' '));
    process.exit(0);
  }
  console.error(`basis diff: ${base}`);
  res.why.forEach((w) => console.error('  ' + w));
  if (res.mode === 'none') { console.error('→ tak ada e2e yang terdampak.'); process.exit(0); }
  const args = ['playwright', 'test', ...(res.mode === 'all' ? [] : res.specs), '--project=hermetic', ...pass];
  console.error(res.mode === 'all' ? '→ SUITE PENUH' : `→ ${res.specs.length} spec`);
  const r = spawnSync('npx', args, { cwd: ROOT, stdio: 'inherit' });
  process.exit(r.status == null ? 1 : r.status);
}

module.exports = { select, allSpecs, globRe };
