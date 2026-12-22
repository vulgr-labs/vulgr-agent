import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type EcosystemType = 'node' | 'python' | 'rust' | 'go';
export type PackageManagerType = 'npm' | 'pnpm' | 'yarn' | 'bun' | 'pip' | 'uv' | 'poetry' | 'cargo' | 'go';
export type PackageDependencyType = 'prod' | 'dev' | 'peer';

export interface PackageInfo {
  name: string;
  version: string;
  type: PackageDependencyType;
  latestVersion?: string;
  wantedVersion?: string;
  hasUpdate?: boolean;
}

export interface ProjectPackagesResult {
  ecosystem: EcosystemType | null;
  manager: PackageManagerType | null;
  manifestFile: string | null;
  packages: PackageInfo[];
  total: number;
  prodCount: number;
  devCount: number;
  error?: string;
}

export interface PackageActionOptions {
  cwd: string;
  action: 'install' | 'uninstall' | 'update';
  packageName: string;
  version?: string;
  isDev?: boolean;
  manager?: PackageManagerType;
}

export interface PackageActionResult {
  success: boolean;
  command: string;
  output: string;
  error?: string;
}

/**
 * Detect the ecosystem and preferred package manager for a project directory.
 */
export function detectEcosystemAndManager(cwd: string): {
  ecosystem: EcosystemType | null;
  manager: PackageManagerType | null;
  manifestFile: string | null;
} {
  if (!cwd || !existsSync(cwd)) {
    return { ecosystem: null, manager: null, manifestFile: null };
  }

  // 1. Node.js (package.json)
  const pkgJsonPath = join(cwd, 'package.json');
  if (existsSync(pkgJsonPath)) {
    let manager: PackageManagerType = 'npm';
    if (existsSync(join(cwd, 'pnpm-lock.yaml'))) {
      manager = 'pnpm';
    } else if (existsSync(join(cwd, 'yarn.lock'))) {
      manager = 'yarn';
    } else if (existsSync(join(cwd, 'bun.lockb')) || existsSync(join(cwd, 'bun.lock'))) {
      manager = 'bun';
    }
    return { ecosystem: 'node', manager, manifestFile: pkgJsonPath };
  }

  // 2. Python (pyproject.toml, requirements.txt, Pipfile)
  const pyprojectPath = join(cwd, 'pyproject.toml');
  const reqsPath = join(cwd, 'requirements.txt');
  const pipfilePath = join(cwd, 'Pipfile');

  if (existsSync(pyprojectPath) || existsSync(reqsPath) || existsSync(pipfilePath)) {
    let manager: PackageManagerType = 'pip';
    if (existsSync(join(cwd, 'uv.lock'))) {
      manager = 'uv';
    } else if (existsSync(join(cwd, 'poetry.lock'))) {
      manager = 'poetry';
    }
    const manifestFile = existsSync(pyprojectPath)
      ? pyprojectPath
      : existsSync(reqsPath)
      ? reqsPath
      : pipfilePath;
    return { ecosystem: 'python', manager, manifestFile };
  }

  // 3. Rust (Cargo.toml)
  const cargoPath = join(cwd, 'Cargo.toml');
  if (existsSync(cargoPath)) {
    return { ecosystem: 'rust', manager: 'cargo', manifestFile: cargoPath };
  }

  // 4. Go (go.mod)
  const goModPath = join(cwd, 'go.mod');
  if (existsSync(goModPath)) {
    return { ecosystem: 'go', manager: 'go', manifestFile: goModPath };
  }

  return { ecosystem: null, manager: null, manifestFile: null };
}

/**
 * Parse Node.js package.json
 */
export function parseNodePackages(content: string): PackageInfo[] {
  try {
    const json = JSON.parse(content);
    const packages: PackageInfo[] = [];

    const deps = json.dependencies || {};
    for (const [name, version] of Object.entries(deps)) {
      packages.push({
        name,
        version: String(version),
        type: 'prod',
      });
    }

    const devDeps = json.devDependencies || {};
    for (const [name, version] of Object.entries(devDeps)) {
      packages.push({
        name,
        version: String(version),
        type: 'dev',
      });
    }

    const peerDeps = json.peerDependencies || {};
    for (const [name, version] of Object.entries(peerDeps)) {
      // Don't duplicate if already listed in dev or prod
      if (!packages.some((p) => p.name === name)) {
        packages.push({
          name,
          version: String(version),
          type: 'peer',
        });
      }
    }

    return packages.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/**
 * Parse Python requirements.txt
 */
export function parsePythonRequirements(content: string): PackageInfo[] {
  const packages: PackageInfo[] = [];
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('-')) {
      continue;
    }

    // Match name and version specifiers (e.g. package==1.0.0, package>=2.0, package~=1.4)
    const match = line.match(/^([a-zA-Z0-9_\-\.]+)\s*(.*)$/);
    if (match) {
      const name = match[1];
      const version = match[2] || '*';
      packages.push({
        name,
        version,
        type: 'prod',
      });
    }
  }

  return packages.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Parse Python pyproject.toml (PEP 621, Poetry, Flit, Hatch)
 */
export function parsePyprojectToml(content: string): PackageInfo[] {
  const packages: PackageInfo[] = [];
  const lines = content.split(/\r?\n/);

  let inDependenciesList = false;
  let inDevDependenciesList = false;
  let currentTable: string | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    // Check for TOML table headers e.g. [project], [tool.poetry.dependencies]
    if (line.startsWith('[')) {
      currentTable = line.replace(/^\[+|\]+$/g, '').trim();
      inDependenciesList = false;
      inDevDependenciesList = false;
      continue;
    }

    // PEP 621 dependencies = [ ... ]
    if (currentTable === 'project' && line.startsWith('dependencies') && line.includes('=')) {
      inDependenciesList = true;
      inDevDependenciesList = false;
      if (line.includes(']')) inDependenciesList = false;
      continue;
    }

    // PEP 621 optional-dependencies / dependency-groups e.g. [dependency-groups] or [project.optional-dependencies]
    if (
      (currentTable === 'dependency-groups' || currentTable === 'project.optional-dependencies') &&
      (line.startsWith('dev') || line.startsWith('test')) &&
      line.includes('=')
    ) {
      inDevDependenciesList = true;
      inDependenciesList = false;
      if (line.includes(']')) inDevDependenciesList = false;
      continue;
    }

    if (inDependenciesList || inDevDependenciesList) {
      if (line.startsWith(']')) {
        inDependenciesList = false;
        inDevDependenciesList = false;
        continue;
      }
      // Extract string inside quotes e.g. "fastapi>=0.100.0", 'requests'
      const strMatch = line.match(/^["']([^"']+)["']/);
      if (strMatch) {
        const spec = strMatch[1].trim();
        // Separate package name and version
        const pkgMatch = spec.match(/^([a-zA-Z0-9_\-\.]+)\s*(.*)$/);
        if (pkgMatch) {
          const name = pkgMatch[1];
          const version = pkgMatch[2] || '*';
          packages.push({
            name,
            version,
            type: inDevDependenciesList ? 'dev' : 'prod',
          });
        }
      }
      continue;
    }

    // Poetry format: [tool.poetry.dependencies] or [tool.poetry.group.dev.dependencies]
    if (currentTable === 'tool.poetry.dependencies' || currentTable?.startsWith('tool.poetry.group.')) {
      const eqIndex = line.indexOf('=');
      if (eqIndex > 0) {
        const name = line.slice(0, eqIndex).trim();
        const rawVal = line.slice(eqIndex + 1).trim();
        if (name.toLowerCase() === 'python') continue; // Skip Python runtime specifier

        let version = rawVal.replace(/^["']|["']$/g, '');
        const versionMatch = rawVal.match(/version\s*=\s*["']([^"']+)["']/);
        if (versionMatch) {
          version = versionMatch[1];
        }

        const isDev = currentTable.includes('dev') || currentTable.includes('test');
        packages.push({
          name,
          version,
          type: isDev ? 'dev' : 'prod',
        });
      }
    }
  }

  // Deduplicate by name
  const unique = new Map<string, PackageInfo>();
  for (const p of packages) {
    if (!unique.has(p.name)) {
      unique.set(p.name, p);
    }
  }

  return Array.from(unique.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Parse Cargo.toml dependencies
 */
export function parseCargoToml(content: string): PackageInfo[] {
  const packages: PackageInfo[] = [];
  const lines = content.split(/\r?\n/);
  let currentSection: 'prod' | 'dev' | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    if (line === '[dependencies]') {
      currentSection = 'prod';
      continue;
    } else if (line === '[dev-dependencies]') {
      currentSection = 'dev';
      continue;
    } else if (line.startsWith('[')) {
      currentSection = null;
      continue;
    }

    if (currentSection) {
      const eqIndex = line.indexOf('=');
      if (eqIndex > 0) {
        const name = line.slice(0, eqIndex).trim();
        const rawVal = line.slice(eqIndex + 1).trim();
        let version = rawVal.replace(/^["']|["']$/g, '');
        // Inline table e.g. { version = "1.0", features = [...] }
        const versionMatch = rawVal.match(/version\s*=\s*["']([^"']+)["']/);
        if (versionMatch) {
          version = versionMatch[1];
        }
        packages.push({
          name,
          version,
          type: currentSection,
        });
      }
    }
  }

  return packages.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Scan packages for a project directory.
 */
export function scanProjectPackages(cwd: string): ProjectPackagesResult {
  const detected = detectEcosystemAndManager(cwd);
  if (!detected.ecosystem || !detected.manifestFile) {
    return {
      ecosystem: null,
      manager: null,
      manifestFile: null,
      packages: [],
      total: 0,
      prodCount: 0,
      devCount: 0,
    };
  }

  try {
    const content = readFileSync(detected.manifestFile, 'utf-8');
    let packages: PackageInfo[] = [];

    if (detected.ecosystem === 'node') {
      packages = parseNodePackages(content);
    } else if (detected.ecosystem === 'python') {
      if (detected.manifestFile.endsWith('pyproject.toml')) {
        packages = parsePyprojectToml(content);
      } else {
        packages = parsePythonRequirements(content);
      }
    } else if (detected.ecosystem === 'rust') {
      packages = parseCargoToml(content);
    }

    const prodCount = packages.filter((p) => p.type === 'prod').length;
    const devCount = packages.filter((p) => p.type === 'dev').length;

    return {
      ecosystem: detected.ecosystem,
      manager: detected.manager,
      manifestFile: detected.manifestFile,
      packages,
      total: packages.length,
      prodCount,
      devCount,
    };
  } catch (err: any) {
    return {
      ecosystem: detected.ecosystem,
      manager: detected.manager,
      manifestFile: detected.manifestFile,
      packages: [],
      total: 0,
      prodCount: 0,
      devCount: 0,
      error: err?.message || String(err),
    };
  }
}

/**
 * Build the shell command for a given package manager action.
 */
export function buildPackageCommand(options: PackageActionOptions): string {
  const manager = options.manager || 'npm';
  const { action, packageName, version, isDev } = options;
  const pkgWithVer = version ? `${packageName}@${version}` : packageName;

  switch (manager) {
    case 'npm':
      if (action === 'install') {
        return isDev ? `npm install --save-dev ${pkgWithVer}` : `npm install ${pkgWithVer}`;
      }
      if (action === 'uninstall') return `npm uninstall ${packageName}`;
      if (action === 'update') return `npm install ${packageName}@latest`;
      break;

    case 'pnpm':
      if (action === 'install') {
        return isDev ? `pnpm add -D ${pkgWithVer}` : `pnpm add ${pkgWithVer}`;
      }
      if (action === 'uninstall') return `pnpm remove ${packageName}`;
      if (action === 'update') return `pnpm update ${packageName}`;
      break;

    case 'yarn':
      if (action === 'install') {
        return isDev ? `yarn add -D ${pkgWithVer}` : `yarn add ${pkgWithVer}`;
      }
      if (action === 'uninstall') return `yarn remove ${packageName}`;
      if (action === 'update') return `yarn upgrade ${packageName}`;
      break;

    case 'bun':
      if (action === 'install') {
        return isDev ? `bun add -d ${pkgWithVer}` : `bun add ${pkgWithVer}`;
      }
      if (action === 'uninstall') return `bun remove ${packageName}`;
      if (action === 'update') return `bun update ${packageName}`;
      break;

    case 'pip':
      if (action === 'install') return `pip install ${version ? `${packageName}==${version}` : packageName}`;
      if (action === 'uninstall') return `pip uninstall -y ${packageName}`;
      if (action === 'update') return `pip install --upgrade ${packageName}`;
      break;

    case 'uv':
      if (action === 'install') {
        return isDev ? `uv add --dev ${pkgWithVer}` : `uv add ${pkgWithVer}`;
      }
      if (action === 'uninstall') return `uv remove ${packageName}`;
      if (action === 'update') return `uv add --upgrade ${packageName}`;
      break;

    case 'poetry':
      if (action === 'install') {
        return isDev ? `poetry add --group dev ${pkgWithVer}` : `poetry add ${pkgWithVer}`;
      }
      if (action === 'uninstall') return `poetry remove ${packageName}`;
      if (action === 'update') return `poetry update ${packageName}`;
      break;

    case 'cargo':
      if (action === 'install') {
        return isDev ? `cargo add --dev ${pkgWithVer}` : `cargo add ${pkgWithVer}`;
      }
      if (action === 'uninstall') return `cargo remove ${packageName}`;
      if (action === 'update') return `cargo update -p ${packageName}`;
      break;

    case 'go':
      if (action === 'install') return `go get ${pkgWithVer}`;
      if (action === 'uninstall') return `go get ${packageName}@none`;
      if (action === 'update') return `go get -u ${packageName}`;
      break;
  }

  return `npm install ${packageName}`;
}

/**
 * Check for available package updates using native package manager CLI.
 */
export async function checkPackageUpdates(
  cwd: string,
  manager: PackageManagerType = 'npm'
): Promise<Record<string, { current: string; wanted?: string; latest: string }>> {
  if (!cwd || !existsSync(cwd)) return {};

  try {
    if (manager === 'npm' || manager === 'pnpm') {
      const cmd = manager;
      // npm/pnpm outdated --json exits with 1 when outdated packages are found, which is normal.
      const result = await execFileAsync(cmd, ['outdated', '--json'], {
        cwd,
        shell: process.platform === 'win32',
        maxBuffer: 5 * 1024 * 1024,
      }).catch((err) => {
        if (err.stdout) {
          return { stdout: err.stdout, stderr: err.stderr };
        }
        return { stdout: '{}', stderr: '' };
      });

      const parsed = JSON.parse(result.stdout || '{}');
      const updates: Record<string, { current: string; wanted?: string; latest: string }> = {};

      for (const [pkgName, details] of Object.entries<any>(parsed)) {
        if (details?.latest) {
          updates[pkgName] = {
            current: details.current || details.wanted || '',
            wanted: details.wanted,
            latest: details.latest,
          };
        }
      }
      return updates;
    }

    if (manager === 'pip') {
      const result = await execFileAsync('pip', ['list', '--outdated', '--format=json'], {
        cwd,
        shell: process.platform === 'win32',
        maxBuffer: 5 * 1024 * 1024,
      }).catch(() => ({ stdout: '[]', stderr: '' }));

      const parsed = JSON.parse(result.stdout || '[]');
      const updates: Record<string, { current: string; latest: string }> = {};

      for (const item of parsed) {
        if (item.name && item.latest_version) {
          updates[item.name] = {
            current: item.version,
            latest: item.latest_version,
          };
        }
      }
      return updates;
    }
  } catch {
    // If CLI outdated check fails, return empty gracefully
    return {};
  }

  return {};
}

/**
 * Execute a package manager action in the background.
 */
export async function executePackageAction(options: PackageActionOptions): Promise<PackageActionResult> {
  const command = buildPackageCommand(options);
  const parts = command.split(' ');
  const file = parts[0];
  const args = parts.slice(1);

  try {
    const { stdout, stderr } = await execFileAsync(file, args, {
      cwd: options.cwd,
      shell: process.platform === 'win32',
      maxBuffer: 10 * 1024 * 1024,
      timeout: 120_000, // 2 minutes limit
    });

    return {
      success: true,
      command,
      output: stdout || stderr || 'Command completed successfully.',
    };
  } catch (err: any) {
    return {
      success: false,
      command,
      output: err?.stdout || '',
      error: err?.stderr || err?.message || String(err),
    };
  }
}
