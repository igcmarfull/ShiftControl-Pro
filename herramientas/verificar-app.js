#!/usr/bin/env node
// Verificación automática del cliente. Sin dependencias: node herramientas/verificar-app.js
//
// 1. Sintaxis de todos los .js de src/ (node --check).
// 2. Pruebas *.test.js de src/ y supabase/functions/<nombre>/<nombre>.test.mjs.
// 3. Cada <script src> y <link href> local de index.html apunta a un archivo
//    que existe (sin contar el ?v=...).
//
// Termina con código 1 si algo falla. La usa .github/workflows/pruebas.yml.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const failures = [];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : walk(full);
    return entry.name.endsWith('.js') ? [full] : [];
  });
}
const rel = file => path.relative(ROOT, file);
const files = walk(path.join(ROOT, 'src')).sort();

let checked = 0;
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  checked++;
  if (result.status !== 0) failures.push(`Sintaxis: ${rel(file)}\n${result.stderr.trim()}`);
}
console.log(`Sintaxis: ${checked} archivos revisados.`);

const tests = files.filter(file => file.endsWith('.test.js'));
for (const file of tests) {
  const result = spawnSync(process.execPath, [file], { encoding: 'utf8', cwd: ROOT });
  const passes = (result.stdout.match(/^PASS /gm) || []).length;
  if (result.status !== 0) {
    failures.push(`Prueba: ${rel(file)}\n${(result.stdout + result.stderr).trim().split('\n').slice(-15).join('\n')}`);
    console.log(`FALLA ${rel(file)}`);
  } else {
    console.log(`ok    ${rel(file)}${passes ? ` (${passes} PASS)` : ''}`);
  }
}

// Pruebas de las Edge Functions (TypeScript sin dependencias: node quita los tipos).
const fnDir = path.join(ROOT, 'supabase', 'functions');
const fnTests = fs.existsSync(fnDir)
  ? fs.readdirSync(fnDir).map(name => path.join(fnDir, name, `${name}.test.mjs`)).filter(file => fs.existsSync(file)).sort()
  : [];
for (const file of fnTests) {
  const result = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', file], { encoding: 'utf8', cwd: ROOT });
  const passes = (result.stdout.match(/^PASS /gm) || []).length;
  if (result.status !== 0) {
    failures.push(`Prueba: ${rel(file)}\n${(result.stdout + result.stderr).trim().split('\n').slice(-15).join('\n')}`);
    console.log(`FALLA ${rel(file)}`);
  } else {
    console.log(`ok    ${rel(file)}${passes ? ` (${passes} PASS)` : ''}`);
  }
}

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const refs = [...html.matchAll(/<(?:script[^>]*\ssrc|link[^>]*\shref)="([^"]+)"/g)]
  .map(match => match[1])
  .filter(ref => !/^(https?:)?\/\//.test(ref) && !ref.startsWith('data:') && !ref.startsWith('#'));
let missing = 0;
for (const ref of refs) {
  const clean = decodeURI(ref.split(/[?#]/)[0]);
  if (!fs.existsSync(path.join(ROOT, clean))) {
    missing++;
    failures.push(`index.html referencia un archivo que no existe: ${ref}`);
  }
}
console.log(`index.html: ${refs.length} referencias locales, ${missing} rotas.`);

if (failures.length) {
  console.error(`\n${failures.length} problema(s):\n\n${failures.join('\n\n')}`);
  process.exit(1);
}
console.log('\nCLIENTE: TODO OK');
