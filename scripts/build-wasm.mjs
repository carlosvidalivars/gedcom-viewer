import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, renameSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cargoBin = join(homedir(), '.cargo', 'bin');
const force = process.argv.slice(2).includes('--force');
const wasmPath = join(root, 'src', 'wasm', 'engine_bg.wasm');
const jsPath = join(root, 'src', 'wasm', 'engine.js');

function executable(command) {
  const local = join(cargoBin, process.platform === 'win32' ? `${command}.exe` : command);
  return existsSync(local) ? local : command;
}

function run(command, args, options = {}) {
  const result = spawnSync(executable(command), args, {
    cwd: root,
    stdio: 'inherit',
    ...options,
  });
  if (result.error) console.error(result.error.message);
  if (result.error || result.status !== 0) process.exit(result.status ?? 1);
  return result;
}

function walkFiles(dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(path, files);
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

function latestInputMtime() {
  const inputs = [
    ...walkFiles(join(root, 'engine', 'src')),
    join(root, 'engine', 'Cargo.toml'),
    join(root, 'engine', 'Cargo.lock'),
    join(root, 'scripts', 'build-wasm.mjs'),
  ];
  let latest = 0;
  for (const path of inputs) {
    if (existsSync(path)) latest = Math.max(latest, statSync(path).mtimeMs);
  }
  return latest;
}

if (!force && existsSync(wasmPath) && existsSync(jsPath)) {
  const generated = Math.min(statSync(wasmPath).mtimeMs, statSync(jsPath).mtimeMs);
  if (generated > latestInputMtime()) {
    console.log('WASM al día; se omite la compilación (usa --force para reconstruir).');
    process.exit(0);
  }
}

function pinnedWasmBindgenVersion() {
  const cargo = readFileSync(join(root, 'engine', 'Cargo.toml'), 'utf8');
  const match = cargo.match(/^\s*wasm-bindgen\s*=\s*["']([^"']+)["']/m);
  if (!match) {
    console.error('No se encontró la dependencia wasm-bindgen en engine/Cargo.toml.');
    process.exit(1);
  }
  const pinned = match[1].trim().replace(/^=/, '').trim();
  if (!/^\d+\.\d+\.\d+/.test(pinned)) {
    console.error(
      `La versión de wasm-bindgen en engine/Cargo.toml debe estar fijada: ${match[1]}`,
    );
    process.exit(1);
  }
  return pinned;
}

function checkWasmBindgenVersion(pinned) {
  const result = spawnSync(executable('wasm-bindgen'), ['--version'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.error || result.status !== 0) {
    console.error('No se pudo ejecutar wasm-bindgen --version.');
    if (result.error) console.error(result.error.message);
    console.error(
      `Instala la versión fijada con: cargo install wasm-bindgen --version ${pinned} --locked`,
    );
    process.exit(1);
  }
  const output = `${result.stdout ?? ''} ${result.stderr ?? ''}`.trim();
  const installed = output.match(/(\d+\.\d+\.\d+[^\s]*)/)?.[1];
  if (installed !== pinned) {
    console.error(
      `wasm-bindgen ${installed ?? '(versión desconocida)'} no coincide con la versión fijada ${pinned} en engine/Cargo.toml.`,
    );
    console.error(
      `Instala la versión correcta con: cargo install wasm-bindgen --version ${pinned} --locked`,
    );
    process.exit(1);
  }
}

function optimizeWasm() {
  const check = spawnSync(executable('wasm-opt'), ['--version'], {
    cwd: root,
    stdio: 'ignore',
  });
  if (check.error || check.status !== 0) return;
  const optimized = `${wasmPath}.opt`;
  run('wasm-opt', ['-O3', wasmPath, '-o', optimized]);
  renameSync(optimized, wasmPath);
}

const pinned = pinnedWasmBindgenVersion();
checkWasmBindgenVersion(pinned);
run('cargo', [
  'build',
  '--locked',
  '--manifest-path',
  'engine/Cargo.toml',
  '--target',
  'wasm32-unknown-unknown',
  '--release',
]);
run('wasm-bindgen', [
  'engine/target/wasm32-unknown-unknown/release/linaje_engine.wasm',
  '--target',
  'web',
  '--out-dir',
  'src/wasm',
  '--out-name',
  'engine',
]);
optimizeWasm();
