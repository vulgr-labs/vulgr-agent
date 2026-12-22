import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  ProjectAuditResult,
  OptimizationRecommendation,
  OptimizationAbstention,
  DeadDependency,
  GhostDependency,
} from './types.js';
import { OPTIMIZATION_RULES, PYPI_TO_IMPORT_MAP, IMPORT_TO_PYPI_MAP } from './rulesCatalog.js';
import { scanProjectSource, getProjectLocalModules } from './scanner.js';
import {
  detectEcosystemAndManager,
  parseNodePackages,
  parsePythonRequirements,
  parsePyprojectToml,
} from '../packageManager.js';

/**
 * Audit a project directory for Dead, Ghost, and Sub-optimal dependencies.
 */
export function auditProject(projectPath: string): ProjectAuditResult {
  const detected = detectEcosystemAndManager(projectPath);
  const ecosystem = detected.ecosystem === 'node' ? 'node' : 'python';

  // Read declared dependencies from manifest
  const declaredDeps: { name: string; file: string }[] = [];
  const manifestFiles: string[] = [];

  if (detected.manifestFile && existsSync(detected.manifestFile)) {
    manifestFiles.push(detected.manifestFile);
    try {
      const content = readFileSync(detected.manifestFile, 'utf-8');
      if (detected.ecosystem === 'node') {
        const pkgs = parseNodePackages(content);
        for (const p of pkgs) declaredDeps.push({ name: p.name, file: detected.manifestFile });
      } else {
        const pkgs = detected.manifestFile.endsWith('pyproject.toml')
          ? parsePyprojectToml(content)
          : parsePythonRequirements(content);
        for (const p of pkgs) declaredDeps.push({ name: p.name, file: detected.manifestFile });
      }
    } catch {}
  }

  // Scan project source files
  const { scannedFiles, importedLibraries } = scanProjectSource(projectPath, ecosystem);

  // Normalize names for comparison
  const normalize = (name: string) => name.toLowerCase().replace(/[-_.]/g, '');

  const importedSet = new Set(Array.from(importedLibraries.keys()).map(normalize));
  const declaredMap = new Map<string, string>();
  for (const d of declaredDeps) {
    declaredMap.set(normalize(d.name), d.file);
  }

  // 1. Detect Dead Dependencies (Declared in manifest, but never imported in code)
  // Exclude common dev/test/build tooling (pytest, black, ruff, eslint, prettier, ts-node, etc.)
  const DEV_TOOLS_WHITELIST = new Set([
    'pytest', 'ruff', 'black', 'flake8', 'mypy', 'pytestcov', 'pytestasyncio', 'pytestmock',
    'coverage', 'tox', 'isort', 'bandit', 'typesrequests', 'typesurllib3', 'typespyyaml',
    'pip', 'wheel', 'setuptools', 'twine', 'build', 'hatch', 'pdm', 'poetry', 'flit',
    'eslint', 'prettier', 'typescript', 'vite', 'vitest', 'jest', 'nodemon', 'concurrently',
    'electron', 'electronbuilder', 'tailwindcss', 'postcss', 'autoprefixer'
  ]);

  const localModules = getProjectLocalModules(projectPath, scannedFiles);

  const deadDependencies: DeadDependency[] = [];
  for (const d of declaredDeps) {
    const norm = normalize(d.name);
    if (DEV_TOOLS_WHITELIST.has(norm) || d.name.startsWith('@types/')) continue;

    let isUsed = importedSet.has(norm);
    if (!isUsed) {
      // Check known distribution -> import mappings (e.g., python-dotenv -> dotenv, pyzmq -> zmq)
      const mapped = PYPI_TO_IMPORT_MAP[d.name.toLowerCase()] || PYPI_TO_IMPORT_MAP[norm] || [];
      for (const m of mapped) {
        if (importedSet.has(normalize(m))) {
          isUsed = true;
          break;
        }
      }
    }

    if (!isUsed) {
      deadDependencies.push({
        package: d.name,
        manifestFile: d.file,
      });
    }
  }

  // 2. Detect Ghost Dependencies (Imported in source, but missing from manifest)
  const ghostDependencies: GhostDependency[] = [];
  for (const [libName, info] of importedLibraries.entries()) {
    const norm = normalize(libName);
    const lower = libName.toLowerCase();
    if (
      DEV_TOOLS_WHITELIST.has(norm) ||
      localModules.has(lower) ||
      localModules.has(norm)
    ) {
      continue;
    }

    let isDeclared = declaredMap.has(norm);
    if (!isDeclared) {
      // Check known import -> PyPI distribution mappings (e.g., dotenv -> python-dotenv, zmq -> pyzmq)
      const mappedPypi = IMPORT_TO_PYPI_MAP[lower] || IMPORT_TO_PYPI_MAP[norm];
      if (mappedPypi && declaredMap.has(normalize(mappedPypi))) {
        isDeclared = true;
      }
    }

    if (!isDeclared) {
      ghostDependencies.push({
        package: libName,
        occurrences: info.count,
        files: info.files,
      });
    }
  }

  // 3. Find Optimization Recommendations & Abstentions
  const recommendations: OptimizationRecommendation[] = [];
  const abstentions: OptimizationAbstention[] = [];
  let potentialSizeSavingsKb = 0;

  for (const rule of OPTIMIZATION_RULES) {
    if (rule.ecosystem !== ecosystem) continue;

    const normHeavy = normalize(rule.heavyPackage);
    const isDeclared = declaredMap.has(normHeavy);
    const isImported = importedSet.has(normHeavy);

    if (isDeclared || isImported) {
      const importedInfo = importedLibraries.get(rule.heavyPackage) ||
        Array.from(importedLibraries.entries()).find(([k]) => normalize(k) === normHeavy)?.[1];

      // Check Abstention Gates
      let shouldAbstain = false;
      let abstainReason = '';

      if (rule.abstainIfSymbolsPresent && importedInfo) {
        for (const sym of rule.abstainIfSymbolsPresent) {
          if (importedInfo.symbols.has(sym)) {
            shouldAbstain = true;
            abstainReason = `Abstained: Symbol '${sym}' is called in code, which requires GUI or specific functionality.`;
            break;
          }
        }
      }

      if (shouldAbstain) {
        abstentions.push({
          package: rule.heavyPackage,
          evaluatedAlternative: rule.recommendedAlternative,
          reason: abstainReason,
        });
      } else {
        const savingsKb = rule.bundleSizeFromKb - rule.bundleSizeToKb;
        if (savingsKb > 0) potentialSizeSavingsKb += savingsKb;

        const codeDiffLines = rule.codeDiffTemplate.split(/\r?\n/);
        const original = codeDiffLines.filter(l => l.startsWith('- ')).map(l => l.slice(2)).join('\n');
        const suggested = codeDiffLines.filter(l => l.startsWith('+ ')).map(l => l.slice(2)).join('\n');

        recommendations.push({
          heavyPackage: rule.heavyPackage,
          recommendedAlternative: rule.recommendedAlternative,
          riskTier: rule.riskTier,
          migrationComplexity: rule.migrationComplexity,
          reason: rule.reason,
          codeDiff: { original, suggested },
          savings: {
            bundleSizeFromKb: rule.bundleSizeFromKb,
            bundleSizeToKb: rule.bundleSizeToKb,
            sizeSavedPercent: Math.round((savingsKb / rule.bundleSizeFromKb) * 100),
            memoryRssMbFrom: rule.memoryRssMbFrom,
            memoryRssMbTo: rule.memoryRssMbTo,
            dependenciesSaved: rule.dependenciesSaved,
            summary: rule.savingsSummary,
          },
          affectedFiles: importedInfo?.files,
        });
      }
    }
  }

  return {
    projectPath,
    ecosystem,
    scannedFilesCount: scannedFiles.length,
    manifestFiles,
    declaredDependencies: declaredDeps.map(d => d.name),
    importedLibraries: Array.from(importedLibraries.keys()),
    deadDependencies,
    ghostDependencies,
    recommendations,
    abstentions,
    summary: {
      totalOptimizationsFound: recommendations.length,
      deadCount: deadDependencies.length,
      ghostCount: ghostDependencies.length,
      potentialSizeSavingsKb,
    },
  };
}

/**
 * Safely apply dead package cleanup by removing packages from requirements.txt or package.json
 */
export function removeDeadPackagesFromManifest(
  manifestPath: string,
  packageNames: string[]
): { success: boolean; removedCount: number; error?: string } {
  if (!existsSync(manifestPath)) {
    return { success: false, removedCount: 0, error: 'Manifest file not found' };
  }

  try {
    const toRemove = new Set(packageNames.map(p => p.toLowerCase().replace(/[-_.]/g, '')));
    let removedCount = 0;

    if (manifestPath.endsWith('package.json')) {
      const content = readFileSync(manifestPath, 'utf-8');
      const json = JSON.parse(content);
      for (const key of ['dependencies', 'devDependencies', 'peerDependencies']) {
        if (json[key]) {
          for (const pkg of Object.keys(json[key])) {
            if (toRemove.has(pkg.toLowerCase().replace(/[-_.]/g, ''))) {
              delete json[key][pkg];
              removedCount++;
            }
          }
        }
      }
      writeFileSync(manifestPath, JSON.stringify(json, null, 2) + '\n', 'utf-8');
      return { success: true, removedCount };
    }

    if (manifestPath.endsWith('.txt') || manifestPath.endsWith('.in')) {
      const content = readFileSync(manifestPath, 'utf-8');
      const lines = content.split(/\r?\n/);
      const remaining: string[] = [];

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) {
          remaining.push(line);
          continue;
        }
        const pkg = trimmed.split(/[;<>=~!\[@\s]/)[0].trim().toLowerCase().replace(/[-_.]/g, '');
        if (toRemove.has(pkg)) {
          removedCount++;
        } else {
          remaining.push(line);
        }
      }

      writeFileSync(manifestPath, remaining.join('\n') + '\n', 'utf-8');
      return { success: true, removedCount };
    }

    if (manifestPath.endsWith('pyproject.toml')) {
      const content = readFileSync(manifestPath, 'utf-8');
      const lines = content.split(/\r?\n/);
      const remaining: string[] = [];
      let inArray = false;
      let currentTable: string | null = null;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();

        if (trimmed.startsWith('[')) {
          currentTable = trimmed.replace(/^\[+|\]+$/g, '').trim();
          inArray = false;
          remaining.push(line);
          continue;
        }

        // Single-line or start of multi-line array
        const isDepArrayKey =
          trimmed.startsWith('dependencies') ||
          trimmed.startsWith('requires') ||
          (currentTable?.includes('dependency') && trimmed.includes('='));

        if (isDepArrayKey && trimmed.includes('[')) {
          if (trimmed.includes(']')) {
            // Single-line array: e.g. dependencies = ["jinja2", "fastapi"]
            const eqIndex = line.indexOf('=');
            const prefix = line.slice(0, eqIndex + 1);
            const arrayPart = line.slice(eqIndex + 1);
            const quoteRegex = /["']([^"']+)["']/g;
            const keptItems: string[] = [];
            let match;
            while ((match = quoteRegex.exec(arrayPart)) !== null) {
              const spec = match[1].trim();
              const pkg = spec.split(/[;<>=~!\[@\s]/)[0].trim().toLowerCase().replace(/[-_.]/g, '');
              if (toRemove.has(pkg)) {
                removedCount++;
              } else {
                keptItems.push(match[0]);
              }
            }
            remaining.push(`${prefix} [${keptItems.join(', ')}]`);
            continue;
          } else {
            // Multi-line array start: e.g. dependencies = [
            inArray = true;
            remaining.push(line);
            continue;
          }
        }

        if (inArray) {
          if (trimmed === ']') {
            inArray = false;
            remaining.push(line);
            continue;
          }
          if (trimmed.endsWith(']')) {
            inArray = false;
            const strMatch = trimmed.match(/^["']([^"']+)["']/);
            if (strMatch) {
              const spec = strMatch[1].trim();
              const pkg = spec.split(/[;<>=~!\[@\s]/)[0].trim().toLowerCase().replace(/[-_.]/g, '');
              if (toRemove.has(pkg)) {
                removedCount++;
                remaining.push(']');
                continue;
              }
            }
            remaining.push(line);
            continue;
          }

          // Quoted item inside multi-line array
          const strMatch = trimmed.match(/^["']([^"']+)["']/);
          if (strMatch) {
            const spec = strMatch[1].trim();
            const pkg = spec.split(/[;<>=~!\[@\s]/)[0].trim().toLowerCase().replace(/[-_.]/g, '');
            if (toRemove.has(pkg)) {
              removedCount++;
              continue; // Drop line
            }
          }
          remaining.push(line);
          continue;
        }

        // Poetry table format: key = "version" or key = { ... }
        if (
          currentTable?.startsWith('tool.poetry.dependencies') ||
          currentTable?.startsWith('tool.poetry.group.')
        ) {
          const eqIndex = trimmed.indexOf('=');
          if (eqIndex > 0) {
            const key = trimmed.slice(0, eqIndex).trim();
            const normKey = key.toLowerCase().replace(/[-_.]/g, '');
            if (toRemove.has(normKey)) {
              removedCount++;
              continue; // Drop line
            }
          }
        }

        remaining.push(line);
      }

      writeFileSync(manifestPath, remaining.join('\n') + '\n', 'utf-8');
      return { success: true, removedCount };
    }

    return { success: false, removedCount: 0, error: 'Unsupported manifest format for direct removal' };
  } catch (err: any) {
    return { success: false, removedCount: 0, error: err?.message || String(err) };
  }
}
