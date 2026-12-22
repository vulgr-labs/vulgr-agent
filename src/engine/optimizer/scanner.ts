import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { DeadDependency, GhostDependency } from './types.js';
import { parsePythonRequirements, parsePyprojectToml, parseNodePackages } from '../packageManager.js';

const IGNORED_DIRECTORIES = new Set([
  'venv',
  '.venv',
  'env',
  '__pycache__',
  '.git',
  'node_modules',
  'dist',
  'build',
  '.tox',
  '.mypy_cache',
  '.pytest_cache',
  '.idea',
  '.vscode',
  'dist_electron',
]);

const PYTHON_STDLIB = new Set([
  '_thread', 'abc', 'aifc', 'argparse', 'array', 'ast', 'asynchat', 'asyncio', 'asyncore',
  'atexit', 'audioop', 'base64', 'bdb', 'binascii', 'binhex', 'bisect', 'builtins', 'bz2',
  'calendar', 'cgi', 'cgitb', 'chunk', 'cmath', 'cmd', 'code', 'codecs', 'codeop',
  'collections', 'colorsys', 'compileall', 'concurrent', 'configparser', 'contextlib',
  'contextvars', 'copy', 'copyreg', 'cProfile', 'crypt', 'csv', 'ctypes', 'curses',
  'dataclasses', 'datetime', 'dbm', 'decimal', 'difflib', 'dis', 'distutils', 'doctest',
  'email', 'encodings', 'ensurepip', 'enum', 'errno', 'faulthandler', 'fcntl', 'filecmp',
  'fileinput', 'fnmatch', 'formatter', 'fractions', 'ftplib', 'functools', 'gc', 'getopt',
  'getpass', 'gettext', 'glob', 'graphlib', 'grp', 'gzip', 'hashlib', 'heapq', 'hmac',
  'html', 'http', 'idlelib', 'imaplib', 'imghdr', 'imp', 'importlib', 'inspect', 'io',
  'ipaddress', 'itertools', 'json', 'keyword', 'lib2to3', 'linecache', 'locale', 'logging',
  'lzma', 'mailbox', 'mailcap', 'marshal', 'math', 'mimetypes', 'mmap', 'modulefinder',
  'msilib', 'msvcrt', 'multiprocessing', 'netrc', 'nis', 'nntplib', 'numbers', 'operator',
  'optparse', 'os', 'ossaudiodev', 'parser', 'pathlib', 'pdb', 'pickle', 'pickletools',
  'pipes', 'pkgutil', 'platform', 'plistlib', 'poplib', 'posix', 'posixpath', 'pprint',
  'profile', 'pstats', 'pty', 'pwd', 'py_compile', 'pyclbr', 'pydoc', 'pydoc_data',
  'pyexpat', 'queue', 'quopri', 'random', 're', 'readline', 'reprlib', 'resource',
  'rlcompleter', 'runpy', 'sched', 'secrets', 'select', 'selectors', 'shelve', 'shlex',
  'shutil', 'signal', 'site', 'smtpd', 'smtplib', 'sndhdr', 'socket', 'socketserver',
  'spwd', 'sqlite3', 'sre', 'sre_compile', 'sre_constants', 'sre_parse', 'ssl', 'stat',
  'statistics', 'string', 'stringprep', 'struct', 'subprocess', 'sunau', 'symbol',
  'symtable', 'sys', 'sysconfig', 'syslog', 'tabnanny', 'tarfile', 'telnetlib', 'tempfile',
  'termios', 'test', 'textwrap', 'threading', 'time', 'timeit', 'tkinter', 'token',
  'tokenize', 'tomllib', 'trace', 'traceback', 'tracemalloc', 'tty', 'turtle', 'turtledemo',
  'types', 'typing', 'unicodedata', 'unittest', 'urllib', 'uu', 'uuid', 'venv', 'warnings',
  'wave', 'weakref', 'webbrowser', 'winreg', 'winsound', 'wsgiref', 'xdrlib', 'xml',
  'xmlrpc', 'zipapp', 'zipfile', 'zipimport', 'zlib', 'zoneinfo'
]);

const NODE_BUILTINS = new Set([
  'assert', 'async_hooks', 'buffer', 'child_process', 'cluster', 'console', 'constants',
  'crypto', 'dgram', 'diagnostics_channel', 'dns', 'domain', 'events', 'fs', 'http', 'http2',
  'https', 'inspector', 'module', 'net', 'os', 'path', 'perf_hooks', 'process', 'punycode',
  'querystring', 'readline', 'repl', 'stream', 'string_decoder', 'test', 'timers', 'tls',
  'trace_events', 'tty', 'url', 'util', 'v8', 'vm', 'wasi', 'worker_threads', 'zlib',
  'node:assert', 'node:buffer', 'node:child_process', 'node:crypto', 'node:events', 'node:fs',
  'node:http', 'node:https', 'node:net', 'node:os', 'node:path', 'node:process', 'node:stream',
  'node:test', 'node:timers', 'node:url', 'node:util'
]);

export interface ScannedProjectCode {
  scannedFiles: string[];
  importedLibraries: Map<string, { count: number; files: string[]; symbols: Set<string> }>;
}

/**
 * Extract imported library names and called symbols from Python source code.
 */
export function extractPythonImports(code: string): { libraries: string[]; symbols: string[] } {
  const libraries = new Set<string>();
  const symbols = new Set<string>();
  const lines = code.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    // import foo, bar
    const importMatch = line.match(/^import\s+([a-zA-Z0-9_,\s\.]+)/);
    if (importMatch) {
      const parts = importMatch[1].split(',');
      for (const p of parts) {
        const rootPkg = p.trim().split('.')[0].split(/\s+as\s+/)[0].trim();
        if (rootPkg) libraries.add(rootPkg);
      }
      continue;
    }

    // from foo.bar import baz, qux
    const fromMatch = line.match(/^from\s+([a-zA-Z0-9_\.]+)\s+import\s+(.+)$/);
    if (fromMatch) {
      const rootPkg = fromMatch[1].trim().split('.')[0];
      if (rootPkg && rootPkg !== '.') {
        libraries.add(rootPkg);
      }
      const importedSymbols = fromMatch[2].split(',');
      for (const s of importedSymbols) {
        const symbol = s.trim().split(/\s+as\s+/)[0].trim();
        if (symbol && symbol !== '(' && symbol !== ')') {
          symbols.add(symbol);
        }
      }
    }
  }

  return {
    libraries: Array.from(libraries),
    symbols: Array.from(symbols),
  };
}

/**
 * Extract imported library names from JS/TS source code.
 */
export function extractJsImports(code: string): string[] {
  const libraries = new Set<string>();
  const lines = code.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//') || line.startsWith('/*')) continue;

    // import ... from 'package'
    const fromMatch = line.match(/(?:import|from)\s+['"]([^'"]+)['"]/);
    if (fromMatch) {
      const spec = fromMatch[1].trim();
      if (
        !spec.startsWith('.') &&
        !spec.startsWith('/') &&
        !spec.startsWith('@/') &&
        !spec.startsWith('~/') &&
        !spec.startsWith('#') &&
        !spec.startsWith('node:')
      ) {
        const root = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
        libraries.add(root);
      }
    }

    // dynamic import('package')
    const dynMatch = line.match(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/);
    if (dynMatch) {
      const spec = dynMatch[1].trim();
      if (
        !spec.startsWith('.') &&
        !spec.startsWith('/') &&
        !spec.startsWith('@/') &&
        !spec.startsWith('~/') &&
        !spec.startsWith('#') &&
        !spec.startsWith('node:')
      ) {
        const root = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
        libraries.add(root);
      }
    }

    // require('package')
    const reqMatch = line.match(/require\s*\(\s*['"]([^'"]+)['"]\s*\)/);
    if (reqMatch) {
      const spec = reqMatch[1].trim();
      if (
        !spec.startsWith('.') &&
        !spec.startsWith('/') &&
        !spec.startsWith('@/') &&
        !spec.startsWith('~/') &&
        !spec.startsWith('#') &&
        !spec.startsWith('node:')
      ) {
        const root = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
        libraries.add(root);
      }
    }
  }

  return Array.from(libraries);
}

/**
 * Discover project-local module stems and package directories
 * so internal imports (e.g. 'core', 'routers', 'main', 'weather_api') are not treated as ghost dependencies.
 */
export function getProjectLocalModules(projectPath: string, scannedFiles: string[] = []): Set<string> {
  const localModules = new Set<string>();

  // 1. Direct children in project root
  try {
    const entries = readdirSync(projectPath);
    for (const entry of entries) {
      if (IGNORED_DIRECTORIES.has(entry) || entry.startsWith('.')) continue;
      const full = join(projectPath, entry);
      try {
        const st = statSync(full);
        if (st.isDirectory()) {
          const lower = entry.toLowerCase();
          localModules.add(lower);
          localModules.add(lower.replace(/[-_.]/g, ''));

          // If src / app / lib / packages directory, inspect its children as well
          if (['src', 'app', 'lib', 'packages'].includes(lower)) {
            try {
              const subEntries = readdirSync(full);
              for (const sub of subEntries) {
                if (sub.startsWith('.')) continue;
                const subLower = sub.toLowerCase();
                const stem = subLower.replace(/\.(py|ts|tsx|js|jsx|mjs|cjs)$/, '');
                localModules.add(stem);
                localModules.add(stem.replace(/[-_.]/g, ''));
              }
            } catch {}
          }
        } else if (st.isFile()) {
          const lower = entry.toLowerCase();
          const stem = lower.replace(/\.(py|ts|tsx|js|jsx|mjs|cjs)$/, '');
          localModules.add(stem);
          localModules.add(stem.replace(/[-_.]/g, ''));
        }
      } catch {}
    }
  } catch {}

  // 2. Relative segments from scanned files
  for (const file of scannedFiles) {
    const rel = file.slice(projectPath.length).replace(/^[\\\/]+/, '');
    const parts = rel.split(/[\\\/]/);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i].toLowerCase();
      if (!part || IGNORED_DIRECTORIES.has(part) || part.startsWith('.')) continue;

      if (i === parts.length - 1) {
        const stem = part.replace(/\.(py|ts|tsx|js|jsx|mjs|cjs)$/, '');
        localModules.add(stem);
        localModules.add(stem.replace(/[-_.]/g, ''));
      } else {
        localModules.add(part);
        localModules.add(part.replace(/[-_.]/g, ''));
      }
    }
  }

  return localModules;
}

/**
 * Walk a project directory recursively, collecting files of specified extensions.
 */
export function walkProjectDirectory(dir: string, extensions: string[], maxFiles = 1000): string[] {
  const results: string[] = [];

  function walk(current: string) {
    if (results.length >= maxFiles) return;

    let entries: string[] = [];
    try {
      entries = readdirSync(current);
    } catch {
      return;
    }

    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      if (IGNORED_DIRECTORIES.has(entry) || entry.startsWith('.')) continue;

      const fullPath = join(current, entry);
      try {
        const st = statSync(fullPath);
        if (st.isDirectory()) {
          walk(fullPath);
        } else if (st.isFile()) {
          if (extensions.some((ext) => entry.endsWith(ext))) {
            results.push(fullPath);
          }
        }
      } catch {}
    }
  }

  walk(dir);
  return results;
}

/**
 * Scan a project's source code and manifests to identify Dead and Ghost dependencies.
 */
export function scanProjectSource(
  projectPath: string,
  ecosystem: 'python' | 'node'
): ScannedProjectCode {
  const extensions = ecosystem === 'python' ? ['.py'] : ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'];
  const files = walkProjectDirectory(projectPath, extensions);
  const localModules = getProjectLocalModules(projectPath, files);
  const importedMap = new Map<string, { count: number; files: string[]; symbols: Set<string> }>();

  for (const file of files) {
    try {
      const content = readFileSync(file, 'utf-8');
      if (ecosystem === 'python') {
        const { libraries, symbols } = extractPythonImports(content);
        for (const lib of libraries) {
          const lower = lib.toLowerCase();
          const norm = lower.replace(/[-_.]/g, '');
          if (PYTHON_STDLIB.has(lower) || localModules.has(lower) || localModules.has(norm)) {
            continue;
          }
          const existing = importedMap.get(lib) || { count: 0, files: [], symbols: new Set() };
          existing.count++;
          if (!existing.files.includes(file)) existing.files.push(file);
          symbols.forEach((s) => existing.symbols.add(s));
          importedMap.set(lib, existing);
        }
      } else {
        const libs = extractJsImports(content);
        for (const lib of libs) {
          const lower = lib.toLowerCase();
          const norm = lower.replace(/[-_.]/g, '');
          if (
            NODE_BUILTINS.has(lib) ||
            NODE_BUILTINS.has(lower) ||
            localModules.has(lower) ||
            localModules.has(norm)
          ) {
            continue;
          }
          const existing = importedMap.get(lib) || { count: 0, files: [], symbols: new Set() };
          existing.count++;
          if (!existing.files.includes(file)) existing.files.push(file);
          importedMap.set(lib, existing);
        }
      }
    } catch {}
  }

  return {
    scannedFiles: files,
    importedLibraries: importedMap,
  };
}
