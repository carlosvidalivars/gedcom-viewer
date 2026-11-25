import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const cargoBin = join(homedir(), '.cargo', 'bin');

for (const [command, args] of [
  ['cargo', ['build', '--locked', '--manifest-path', 'engine/Cargo.toml', '--target', 'wasm32-unknown-unknown', '--release']],
  ['wasm-bindgen', ['engine/target/wasm32-unknown-unknown/release/linaje_engine.wasm', '--target', 'web', '--out-dir', 'src/wasm', '--out-name', 'engine']],
]) {
  const local = join(cargoBin, process.platform === 'win32' ? `${command}.exe` : command);
  const executable = existsSync(local) ? local : command;
  const result = spawnSync(executable, args, { stdio: 'inherit' });
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) process.exit(result.status ?? 1);
}
