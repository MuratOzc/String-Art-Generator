// Runs cargo for the Rust solver. `node scripts/build-wasm.mjs` compiles it
// to WebAssembly and copies it next to the worker; `... test` runs its tests.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const exe = process.platform === 'win32' ? 'cargo.exe' : 'cargo';
const local = join(homedir(), '.cargo', 'bin', exe);
const cargo = existsSync(local) ? local : 'cargo';
const run = (args) => execFileSync(cargo, [...args, '--manifest-path', 'solver/Cargo.toml'], { stdio: 'inherit' });

if (process.argv[2] === 'test') {
  run(['test', '--release']);
} else {
  run(['build', '--release', '--target', 'wasm32-unknown-unknown']);
  copyFileSync('solver/target/wasm32-unknown-unknown/release/stringart_solver.wasm', 'src/solver/solver.wasm');
  console.log('solver.wasm updated');
}
