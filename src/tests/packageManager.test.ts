import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseNodePackages,
  parsePythonRequirements,
  parsePyprojectToml,
  parseCargoToml,
  detectEcosystemAndManager,
  buildPackageCommand,
  scanProjectPackages,
} from '../engine/packageManager.js';

test('parseNodePackages - correctly parses prod, dev, and peer dependencies', () => {
  const samplePkg = JSON.stringify({
    name: 'test-app',
    dependencies: {
      react: '^18.2.0',
      zod: '^3.22.4',
    },
    devDependencies: {
      typescript: '^5.3.3',
      vite: '^5.0.0',
    },
    peerDependencies: {
      react: '>=18.0.0',
      tailwindcss: '^3.0.0',
    },
  });

  const pkgs = parseNodePackages(samplePkg);
  assert.equal(pkgs.length, 5); // react (prod), zod (prod), typescript (dev), vite (dev), tailwindcss (peer)

  const reactPkg = pkgs.find((p) => p.name === 'react');
  assert.ok(reactPkg);
  assert.equal(reactPkg.type, 'prod');
  assert.equal(reactPkg.version, '^18.2.0');

  const tsPkg = pkgs.find((p) => p.name === 'typescript');
  assert.ok(tsPkg);
  assert.equal(tsPkg.type, 'dev');

  const tailwindPkg = pkgs.find((p) => p.name === 'tailwindcss');
  assert.ok(tailwindPkg);
  assert.equal(tailwindPkg.type, 'peer');
});

test('parsePythonRequirements - parses various version specifiers and ignores comments', () => {
  const sampleReqs = `
# Core web framework
fastapi>=0.100.0
uvicorn[standard]==0.23.2

# Testing tools
pytest~=7.4.0
requests
  `;

  const pkgs = parsePythonRequirements(sampleReqs);
  assert.equal(pkgs.length, 4);

  const fastapi = pkgs.find((p) => p.name === 'fastapi');
  assert.ok(fastapi);
  assert.equal(fastapi.version, '>=0.100.0');

  const requests = pkgs.find((p) => p.name === 'requests');
  assert.ok(requests);
  assert.equal(requests.version, '*');
});

test('parsePyprojectToml - parses PEP 621 dependencies without capturing metadata', () => {
  const samplePyproject = `
[project]
name = "vip-vehicle-assistant"
version = "0.1.0"
description = "VIP Vehicle Voice Assistant with AI Integration"
authors = [{ name = "Admin", email = "admin@example.com" }]
license = { text = "Proprietary" }
dependencies = [
    "fastapi>=0.110.0",
    "uvicorn[standard]>=0.28.0",
    "pydantic>=2.6.0",
    "requests",
]

[dependency-groups]
dev = [
    "pytest>=8.0.0",
    "ruff>=0.3.0",
]
`;

  const pkgs = parsePyprojectToml(samplePyproject);
  assert.equal(pkgs.length, 6);

  // Ensure metadata fields are not parsed as packages
  assert.equal(pkgs.some((p) => p.name === 'authors'), false);
  assert.equal(pkgs.some((p) => p.name === 'description'), false);
  assert.equal(pkgs.some((p) => p.name === 'license'), false);

  const fastapi = pkgs.find((p) => p.name === 'fastapi');
  assert.ok(fastapi);
  assert.equal(fastapi.type, 'prod');
  assert.equal(fastapi.version, '>=0.110.0');

  const pytest = pkgs.find((p) => p.name === 'pytest');
  assert.ok(pytest);
  assert.equal(pytest.type, 'dev');
  assert.equal(pytest.version, '>=8.0.0');
});

test('parseCargoToml - parses dependencies and dev-dependencies', () => {
  const sampleCargo = `
[package]
name = "my_rust_app"
version = "0.1.0"

[dependencies]
serde = "1.0"
tokio = { version = "1.28", features = ["full"] }

[dev-dependencies]
tempfile = "3.8"
`;

  const pkgs = parseCargoToml(sampleCargo);
  assert.equal(pkgs.length, 3);

  const serde = pkgs.find((p) => p.name === 'serde');
  assert.ok(serde);
  assert.equal(serde.type, 'prod');
  assert.equal(serde.version, '1.0');

  const tokio = pkgs.find((p) => p.name === 'tokio');
  assert.ok(tokio);
  assert.equal(tokio.type, 'prod');
  assert.equal(tokio.version, '1.28');

  const tempfile = pkgs.find((p) => p.name === 'tempfile');
  assert.ok(tempfile);
  assert.equal(tempfile.type, 'dev');
  assert.equal(tempfile.version, '3.8');
});

test('detectEcosystemAndManager & scanProjectPackages - detects current repository correctly', () => {
  const cwd = process.cwd();
  const detection = detectEcosystemAndManager(cwd);
  assert.equal(detection.ecosystem, 'node');
  assert.ok(detection.manifestFile?.endsWith('package.json'));

  const result = scanProjectPackages(cwd);
  assert.equal(result.ecosystem, 'node');
  assert.ok(result.total > 0);
  assert.ok(result.packages.some((p) => p.name === 'electron' || p.name === 'react' || p.name === 'node-pty'));
});

test('buildPackageCommand - formats commands across ecosystems', () => {
  // npm
  assert.equal(
    buildPackageCommand({ cwd: '.', action: 'install', packageName: 'lodash', manager: 'npm' }),
    'npm install lodash'
  );
  assert.equal(
    buildPackageCommand({ cwd: '.', action: 'install', packageName: 'jest', isDev: true, manager: 'npm' }),
    'npm install --save-dev jest'
  );
  assert.equal(
    buildPackageCommand({ cwd: '.', action: 'uninstall', packageName: 'lodash', manager: 'npm' }),
    'npm uninstall lodash'
  );
  assert.equal(
    buildPackageCommand({ cwd: '.', action: 'update', packageName: 'lodash', manager: 'npm' }),
    'npm install lodash@latest'
  );

  // pnpm
  assert.equal(
    buildPackageCommand({ cwd: '.', action: 'install', packageName: 'zod', isDev: true, manager: 'pnpm' }),
    'pnpm add -D zod'
  );
  assert.equal(
    buildPackageCommand({ cwd: '.', action: 'uninstall', packageName: 'zod', manager: 'pnpm' }),
    'pnpm remove zod'
  );

  // python (pip & uv)
  assert.equal(
    buildPackageCommand({ cwd: '.', action: 'install', packageName: 'requests', manager: 'pip' }),
    'pip install requests'
  );
  assert.equal(
    buildPackageCommand({ cwd: '.', action: 'update', packageName: 'requests', manager: 'pip' }),
    'pip install --upgrade requests'
  );
  assert.equal(
    buildPackageCommand({ cwd: '.', action: 'install', packageName: 'polars', isDev: true, manager: 'uv' }),
    'uv add --dev polars'
  );

  // cargo
  assert.equal(
    buildPackageCommand({ cwd: '.', action: 'install', packageName: 'axum', manager: 'cargo' }),
    'cargo add axum'
  );
  assert.equal(
    buildPackageCommand({ cwd: '.', action: 'update', packageName: 'axum', manager: 'cargo' }),
    'cargo update -p axum'
  );
});
