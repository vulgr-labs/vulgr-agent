import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractPythonImports, extractJsImports } from '../engine/optimizer/scanner.js';
import { auditProject, removeDeadPackagesFromManifest } from '../engine/optimizer/engine.js';

test('extractPythonImports - accurately extracts modules and called symbols', () => {
  const code = `
import os
import requests, sys
from pandas import DataFrame, read_csv as rc
from cv2 import imshow, waitKey

def process():
    df = rc("data.csv")
    res = requests.get("https://api.example.com")
`;

  const { libraries, symbols } = extractPythonImports(code);
  assert.ok(libraries.includes('requests'));
  assert.ok(libraries.includes('pandas'));
  assert.ok(libraries.includes('cv2'));
  assert.ok(libraries.includes('os'));

  assert.ok(symbols.includes('DataFrame'));
  assert.ok(symbols.includes('imshow'));
});

test('extractJsImports - extracts npm package names and ignores builtins', () => {
  const code = `
import React, { useState } from 'react';
import lodash from 'lodash';
import { format } from 'date-fns';
const fs = require('fs');
const utils = require('./localUtils');
`;

  const libs = extractJsImports(code);
  assert.ok(libs.includes('react'));
  assert.ok(libs.includes('lodash'));
  assert.ok(libs.includes('date-fns'));
  assert.equal(libs.includes('./localUtils'), false);
});

test('auditProject - detects Dead, Ghost, and Drop-in optimization recommendations', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'vulgr-optimizer-test-'));

  try {
    // 1. Create requirements.txt
    const reqs = `
requests>=2.28.0
pandas>=2.0.0
opencv-python>=4.8.0
dead_package_legacy==1.0.0
pytest>=8.0.0
`;
    writeFileSync(join(tempDir, 'requirements.txt'), reqs, 'utf-8');

    // 2. Create python source files
    const appPy = `
import requests
from cv2 import cvtColor # Does NOT use imshow!
import ghost_lib # Not declared in requirements!

def run():
    requests.get("https://example.com")
`;
    writeFileSync(join(tempDir, 'main.py'), appPy, 'utf-8');

    // 3. Audit project
    const report = auditProject(tempDir);

    assert.equal(report.ecosystem, 'python');
    assert.ok(report.scannedFilesCount >= 1);

    // Dead dependencies (dead_package_legacy should be dead, pytest should be ignored as dev tool)
    assert.ok(report.deadDependencies.some((d) => d.package === 'dead_package_legacy'));
    assert.equal(report.deadDependencies.some((d) => d.package === 'pytest'), false);

    // Ghost dependencies (ghost_lib used in code but not in requirements)
    assert.ok(report.ghostDependencies.some((g) => g.package === 'ghost_lib'));

    // Recommendations (opencv-python should suggest opencv-python-headless since imshow is absent)
    const opencvRec = report.recommendations.find((r) => r.heavyPackage === 'opencv-python');
    assert.ok(opencvRec);
    assert.equal(opencvRec.recommendedAlternative, 'opencv-python-headless');
    assert.equal(opencvRec.riskTier, 'tier2_identical_api_variant');

    // Requests -> httpx recommendation
    const reqRec = report.recommendations.find((r) => r.heavyPackage === 'requests');
    assert.ok(reqRec);
    assert.equal(reqRec.recommendedAlternative, 'httpx');

    // opencv-python mapped to cv2 import should NOT be marked as dead
    assert.equal(report.deadDependencies.some((d) => d.package === 'opencv-python'), false);

    // 4. Test removing dead package
    const removeResult = removeDeadPackagesFromManifest(
      join(tempDir, 'requirements.txt'),
      ['dead_package_legacy']
    );
    assert.equal(removeResult.success, true);
    assert.equal(removeResult.removedCount, 1);

    // Re-audit to verify dead package is gone
    const reAudit = auditProject(tempDir);
    assert.equal(reAudit.deadDependencies.some((d) => d.package === 'dead_package_legacy'), false);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('removeDeadPackagesFromManifest - supports pyproject.toml (PEP 621 & Poetry)', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'vulgr-toml-test-'));

  try {
    const tomlContent = `[project]
name = "sample-python-app"
version = "0.1.0"
dependencies = [
    "fastapi>=0.100.0",
    "jinja2>=3.1.2",
    "nest-asyncio",
    "requests",
]

[dependency-groups]
dev = [
    "pytest>=7.0",
    "black",
]

[tool.poetry.dependencies]
python = "^3.11"
pyzmq = "^25.0"
unused_poetry_pkg = "^1.0"
`;

    const manifestPath = join(tempDir, 'pyproject.toml');
    writeFileSync(manifestPath, tomlContent, 'utf-8');

    // Remove jinja2 and unused_poetry_pkg
    const res = removeDeadPackagesFromManifest(manifestPath, ['jinja2', 'unused_poetry_pkg']);
    assert.equal(res.success, true);
    assert.equal(res.removedCount, 2);

    const updated = readFileSync(manifestPath, 'utf-8');
    assert.equal(updated.includes('jinja2'), false);
    assert.equal(updated.includes('unused_poetry_pkg'), false);
    assert.ok(updated.includes('fastapi>=0.100.0'));
    assert.ok(updated.includes('nest-asyncio'));
    assert.ok(updated.includes('pyzmq = "^25.0"'));
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('auditProject - excludes stdlib, local project modules, and mapped imports', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'vulgr-stdlib-local-test-'));

  try {
    const pyproject = `[project]
name = "my-service"
version = "0.1.0"
dependencies = [
    "python-dotenv>=1.0.0",
    "pyzmq>=25.0.0",
    "pyopengl>=3.1.0",
    "unused-lib>=1.0.0",
]
`;
    writeFileSync(join(tempDir, 'pyproject.toml'), pyproject, 'utf-8');

    // Local modules: 'core', 'routers', 'weather_api.py'
    mkdirSync(join(tempDir, 'core'), { recursive: true });
    writeFileSync(join(tempDir, 'core', '__init__.py'), '# core module', 'utf-8');

    mkdirSync(join(tempDir, 'routers'), { recursive: true });
    writeFileSync(join(tempDir, 'routers', 'api.py'), 'from core import db', 'utf-8');

    writeFileSync(join(tempDir, 'weather_api.py'), 'def get_weather(): pass', 'utf-8');

    // Main file importing:
    // 1. Stdlib: ctypes, html, secrets, socketserver, wave
    // 2. Mapped PyPI: dotenv (for python-dotenv), zmq (for pyzmq), OpenGL (for pyopengl)
    // 3. Local modules: core, routers, weather_api
    const mainPy = `import ctypes, html, secrets, socketserver, wave
from dotenv import load_dotenv
import zmq
import OpenGL
import core
from routers import api
import weather_api

load_dotenv()
`;
    writeFileSync(join(tempDir, 'main.py'), mainPy, 'utf-8');

    const report = auditProject(tempDir);

    // Standard library and local modules should NEVER be ghost dependencies
    const ghostNames = report.ghostDependencies.map((g) => g.package.toLowerCase());
    assert.equal(ghostNames.includes('ctypes'), false);
    assert.equal(ghostNames.includes('html'), false);
    assert.equal(ghostNames.includes('secrets'), false);
    assert.equal(ghostNames.includes('socketserver'), false);
    assert.equal(ghostNames.includes('wave'), false);
    assert.equal(ghostNames.includes('core'), false);
    assert.equal(ghostNames.includes('routers'), false);
    assert.equal(ghostNames.includes('weather_api'), false);

    // python-dotenv, pyzmq, pyopengl are mapped and should NOT be dead dependencies
    const deadNames = report.deadDependencies.map((d) => d.package.toLowerCase());
    assert.equal(deadNames.includes('python-dotenv'), false);
    assert.equal(deadNames.includes('pyzmq'), false);
    assert.equal(deadNames.includes('pyopengl'), false);

    // unused-lib was never imported, so it SHOULD be dead
    assert.ok(deadNames.includes('unused-lib'));
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
