import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const androidBaseDir = join(rootDir, 'src-tauri', 'target', 'linaje-android');
const releasesDir = join(androidBaseDir, 'releases');
const manifestPath = join(rootDir, 'src-tauri', 'android-releases.json');
const tauriConfPath = join(rootDir, 'src-tauri', 'tauri.conf.json');
const tauriCargoPath = join(rootDir, 'src-tauri', 'Cargo.toml');
const packageJsonPath = join(rootDir, 'package.json');
const unsignedApkPath = join(
  rootDir,
  'src-tauri',
  'gen',
  'android',
  'app',
  'build',
  'outputs',
  'apk',
  'universal',
  'release',
  'app-universal-release-unsigned.apk',
);
const keystorePath = join(homedir(), '.android', 'debug.keystore');
const buildLogPath = join(androidBaseDir, 'latest-build.log');

function parseArgs(argv) {
  const opts = {
    bump: 'patch',
    version: null,
    keep: 2,
    note: '',
    cleanOnly: false,
    list: false,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--clean-only') opts.cleanOnly = true;
    else if (arg === '--list') opts.list = true;
    else if (arg === '--json') opts.json = true;
    else if (arg.startsWith('--bump=')) opts.bump = arg.slice('--bump='.length);
    else if (arg === '--bump') opts.bump = argv[++i];
    else if (arg.startsWith('--version=')) opts.version = arg.slice('--version='.length);
    else if (arg === '--version') opts.version = argv[++i];
    else if (arg.startsWith('--keep=')) opts.keep = Number(arg.slice('--keep='.length));
    else if (arg === '--keep') opts.keep = Number(argv[++i]);
    else if (arg.startsWith('--note=')) opts.note = arg.slice('--note='.length);
    else if (arg === '--note') opts.note = argv[++i] ?? '';
    else throw new Error(`Opción desconocida: ${arg}`);
  }
  if (!['patch', 'minor', 'major', 'none'].includes(opts.bump)) {
    throw new Error(`--bump inválido (${opts.bump}). Usa: patch, minor, major o none.`);
  }
  if (!Number.isInteger(opts.keep) || opts.keep < 1) {
    throw new Error(`--keep inválido (${opts.keep}). Debe ser un entero >= 1.`);
  }
  return opts;
}

function parseSemver(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  if (!match) throw new Error(`Versión semver inválida: "${version}" (esperado X.Y.Z)`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function semverToVersionCode(version) {
  const [major, minor, patch] = parseSemver(version);
  return major * 1_000_000 + minor * 1_000 + patch;
}

function bumpSemver(version, kind) {
  const [major, minor, patch] = parseSemver(version);
  if (kind === 'none') return `${major}.${minor}.${patch}`;
  if (kind === 'major') return `${major + 1}.0.0`;
  if (kind === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function readManifest() {
  if (!existsSync(manifestPath)) {
    return { latestVersion: null, latestVersionCode: 0, releases: [] };
  }
  const data = JSON.parse(readFileSync(manifestPath, 'utf8'));
  return {
    latestVersion: data.latestVersion ?? null,
    latestVersionCode: Number(data.latestVersionCode ?? 0),
    releases: Array.isArray(data.releases) ? data.releases : [],
  };
}

function writeManifest(manifest) {
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

function readCurrentVersion() {
  const conf = JSON.parse(readFileSync(tauriConfPath, 'utf8'));
  return conf.version;
}

function syncProjectVersion(nextVersion) {
  const tauriConf = JSON.parse(readFileSync(tauriConfPath, 'utf8'));
  tauriConf.version = nextVersion;
  writeFileSync(tauriConfPath, `${JSON.stringify(tauriConf, null, 2)}\n`, 'utf8');

  const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
  pkg.version = nextVersion;
  writeFileSync(packageJsonPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

  const cargo = readFileSync(tauriCargoPath, 'utf8');
  const updatedCargo = cargo.replace(
    /^(\[package\][\s\S]*?^version\s*=\s*")[^"]+(")/m,
    `$1${nextVersion}$2`,
  );
  if (updatedCargo !== cargo) writeFileSync(tauriCargoPath, updatedCargo, 'utf8');
}

function gitInfo() {
  const run = args => {
    const res = spawnSync('git', args, { cwd: rootDir, encoding: 'utf8' });
    return res.status === 0 ? res.stdout.trim() : '';
  };
  const commit = run(['rev-parse', '--short', 'HEAD']) || 'unknown';
  const branch = run(['rev-parse', '--abbrev-ref', 'HEAD']) || 'unknown';
  const dirty = Boolean(run(['status', '--porcelain']));
  return { commit, branch, dirty };
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function cleanupArtifacts(keepCount, keepBasenames = new Set()) {
  const removed = [];
  let freedBytes = 0;

  if (existsSync(androidBaseDir)) {
    for (const entry of readdirSync(androidBaseDir)) {
      const fullPath = join(androidBaseDir, entry);
      if (fullPath === releasesDir || fullPath === buildLogPath) continue;
      const isLegacyArtifact =
        /\.(apk|zip|idsig)$/i.test(entry) || /-build\.log$/i.test(entry) || entry === 'build.log';
      if (!isLegacyArtifact) continue;
      const stat = statSync(fullPath);
      if (!stat.isFile()) continue;
      freedBytes += stat.size;
      rmSync(fullPath, { force: true });
      removed.push(entry);
    }
  }

  if (existsSync(releasesDir)) {
    const groups = new Map();
    for (const entry of readdirSync(releasesDir)) {
      if (!/\.(apk|zip|idsig)$/i.test(entry)) continue;
      const fullPath = join(releasesDir, entry);
      const stat = statSync(fullPath);
      if (!stat.isFile()) continue;
      const key = entry.replace(/\.(apk\.idsig|apk|zip)$/i, '');
      const current = groups.get(key) ?? { key, mtimeMs: 0, files: [] };
      current.mtimeMs = Math.max(current.mtimeMs, stat.mtimeMs);
      current.files.push({ name: entry, path: fullPath, size: stat.size });
      groups.set(key, current);
    }
    const sorted = [...groups.values()].sort((a, b) => b.mtimeMs - a.mtimeMs);
    let kept = 0;
    for (const group of sorted) {
      const protectedGroup = group.files.some(file => keepBasenames.has(file.name));
      if (protectedGroup || kept < keepCount) {
        kept++;
        continue;
      }
      for (const file of group.files) {
        freedBytes += file.size;
        rmSync(file.path, { force: true });
        removed.push(`releases/${file.name}`);
      }
    }
  }

  return { removed, freedBytes };
}

function buildAndroidEnv() {
  const env = { ...process.env };
  const cargoBin = join(homedir(), '.cargo', 'bin');
  const localJdk = join(androidBaseDir, 'jdk', 'Contents', 'Home');
  const localSdk = join(androidBaseDir, 'sdk');
  const ndkRoot = join(androidBaseDir, 'ndk-extract');

  if (!env.JAVA_HOME && existsSync(localJdk)) env.JAVA_HOME = localJdk;
  if (!env.ANDROID_HOME && existsSync(localSdk)) env.ANDROID_HOME = localSdk;
  if (env.ANDROID_HOME && !env.ANDROID_SDK_ROOT) env.ANDROID_SDK_ROOT = env.ANDROID_HOME;

  if (!env.NDK_HOME && existsSync(ndkRoot)) {
    const candidates = readdirSync(ndkRoot)
      .filter(name => name.startsWith('android-ndk-'))
      .sort()
      .reverse();
    if (candidates.length) env.NDK_HOME = join(ndkRoot, candidates[0]);
  }
  if (env.NDK_HOME && !env.ANDROID_NDK_HOME) env.ANDROID_NDK_HOME = env.NDK_HOME;

  const extraPaths = [];
  if (existsSync(cargoBin)) extraPaths.push(cargoBin);
  if (env.JAVA_HOME) extraPaths.push(join(env.JAVA_HOME, 'bin'));
  if (env.ANDROID_HOME) {
    const btDir = join(env.ANDROID_HOME, 'build-tools');
    if (existsSync(btDir)) {
      const versions = readdirSync(btDir).sort().reverse();
      if (versions.length) extraPaths.push(join(btDir, versions[0]));
    }
  }
  env.PATH = [...extraPaths, env.PATH ?? ''].filter(Boolean).join(':');
  return env;
}

function printHelp() {
  console.log(`Uso: npm run android:apk -- [opciones]

Opciones:
  --bump=patch|minor|major|none   Incremento automático de versión (por defecto: patch)
  --version=X.Y.Z                 Fijar una versión concreta
  --note="texto"                  Nota breve para el historial de versiones
  --keep=N                        Número de APKs recientes a conservar (por defecto: 2)
  --clean-only                    Limpiar APKs/ZIPs/logs antiguos sin compilar
  --list                          Mostrar historial de versiones registradas
  --json                          Imprimir resumen final en JSON (útil para T3 Code / scripts)
`);
}

function printHistory(manifest) {
  if (!manifest.releases.length) {
    console.log('No hay versiones registradas en src-tauri/android-releases.json todavía.');
    return;
  }
  console.log(`Última versión: v${manifest.latestVersion} (versionCode ${manifest.latestVersionCode})\n`);
  for (const r of manifest.releases.slice(-15).reverse()) {
    const date = r.builtAt?.slice(0, 16).replace('T', ' ') ?? '';
    const size = r.apkBytes ? formatBytes(r.apkBytes) : '?';
    const note = r.note ? ` — ${r.note}` : '';
    console.log(`v${r.version} (code ${r.versionCode})  ${date}  ${r.commit}  ${size}  ${r.apkName}${note}`);
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const manifest = readManifest();
  if (opts.list) {
    printHistory(manifest);
    return;
  }

  if (opts.cleanOnly) {
    const cleaned = cleanupArtifacts(opts.keep);
    if (opts.json) {
      console.log(JSON.stringify(cleaned, null, 2));
    } else {
      console.log(
        `Limpieza completada: ${cleaned.removed.length} archivos eliminados (${formatBytes(cleaned.freedBytes)} liberados).`,
      );
    }
    return;
  }

  const currentVersion = readCurrentVersion();
  const baseVersion = manifest.latestVersion && semverToVersionCode(manifest.latestVersion) > semverToVersionCode(currentVersion)
    ? manifest.latestVersion
    : currentVersion;
  const nextVersion = opts.version ? (parseSemver(opts.version), opts.version) : bumpSemver(baseVersion, opts.bump);
  const nextVersionCode = semverToVersionCode(nextVersion);

  if (opts.bump !== 'none' && nextVersionCode <= manifest.latestVersionCode) {
    throw new Error(
      `La nueva versión ${nextVersion} (code ${nextVersionCode}) no es superior a la anterior (code ${manifest.latestVersionCode}).`,
    );
  }

  if (!existsSync(keystorePath)) {
    throw new Error(`No se encontró el keystore de firma en ${keystorePath}.`);
  }

  mkdirSync(releasesDir, { recursive: true });
  syncProjectVersion(nextVersion);

  const env = buildAndroidEnv();
  const buildArgs = ['run', 'tauri', '--', 'android', 'build', '--target', 'aarch64', '--apk', '--ci'];
  if (!opts.json) {
    console.log(`Compilando Linaje v${nextVersion} (versionCode ${nextVersionCode}) para Android ARM64...`);
  }
  const build = spawnSync('npm', buildArgs, {
    cwd: rootDir,
    env,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  writeFileSync(buildLogPath, `${build.stdout ?? ''}\n${build.stderr ?? ''}`, 'utf8');
  if (build.status !== 0) {
    const tail = `${build.stdout ?? ''}\n${build.stderr ?? ''}`.trim().split('\n').slice(-30).join('\n');
    console.error(tail);
    throw new Error(`Falló la compilación de Android (log en ${buildLogPath}).`);
  }
  if (!existsSync(unsignedApkPath)) {
    throw new Error(`No se generó la APK sin firmar en ${unsignedApkPath}.`);
  }

  const apkName = `Linaje-v${nextVersion}-arm64.apk`;
  const zipName = `Linaje-v${nextVersion}-arm64.zip`;
  const apkPath = join(releasesDir, apkName);
  const zipPath = join(releasesDir, zipName);

  execFileSync(
    'apksigner',
    [
      'sign',
      '--ks',
      keystorePath,
      '--ks-key-alias',
      'androiddebugkey',
      '--ks-pass',
      'pass:android',
      '--key-pass',
      'pass:android',
      '--v4-signing-enabled',
      'false',
      '--out',
      apkPath,
      unsignedApkPath,
    ],
    { env, stdio: 'pipe' },
  );

  const verifyOut = execFileSync('apksigner', ['verify', '--print-certs', apkPath], {
    env,
    encoding: 'utf8',
  });
  const certMatch = verifyOut.match(/certificate SHA-256 digest:\s*([0-9a-f]+)/i);
  const certSha256 = certMatch ? certMatch[1] : '';

  execFileSync('zipalign', ['-c', '-P', '16', '4', apkPath], { env, stdio: 'pipe' });

  rmSync(zipPath, { force: true });
  execFileSync('zip', ['-q', '-j', zipPath, apkPath], { env, stdio: 'pipe' });
  execFileSync('unzip', ['-tq', zipPath], { env, stdio: 'pipe' });

  const apkBytes = statSync(apkPath).size;
  const zipBytes = statSync(zipPath).size;
  const git = gitInfo();

  const cleaned = cleanupArtifacts(opts.keep, new Set([apkName, zipName]));

  const record = {
    version: nextVersion,
    versionCode: nextVersionCode,
    builtAt: new Date().toISOString(),
    commit: git.commit,
    branch: git.branch,
    dirty: git.dirty,
    apkName,
    apkBytes,
    zipName,
    zipBytes,
    certSha256,
    note: opts.note.trim(),
  };

  manifest.latestVersion = nextVersion;
  manifest.latestVersionCode = nextVersionCode;
  manifest.releases = manifest.releases.filter(item => item.version !== nextVersion);
  manifest.releases.push(record);
  if (manifest.releases.length > 50) manifest.releases = manifest.releases.slice(-50);
  writeManifest(manifest);

  const summary = {
    ...record,
    apkPath,
    zipPath,
    removedCount: cleaned.removed.length,
    freedBytes: cleaned.freedBytes,
    keptReleases: opts.keep,
  };

  if (opts.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`APK lista: ${basename(apkPath)} (${formatBytes(apkBytes)})`);
    console.log(`ZIP listo: ${basename(zipPath)} (${formatBytes(zipBytes)})`);
    console.log(`Ruta APK:  ${apkPath}`);
    console.log(`Ruta ZIP:  ${zipPath}`);
    console.log(`Versión:   v${nextVersion} (versionCode ${nextVersionCode}) · commit ${git.commit}`);
    if (cleaned.removed.length) {
      console.log(
        `Limpieza:  ${cleaned.removed.length} archivos antiguos eliminados (${formatBytes(cleaned.freedBytes)} liberados).`,
      );
    }
  }
}

try {
  main();
} catch (error) {
  console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
