import type { OptimizationRecommendation, RiskTier, MigrationComplexity } from './types.js';

export interface CatalogRule {
  id: string;
  ecosystem: 'python' | 'node';
  heavyPackage: string;
  recommendedAlternative: string;
  riskTier: RiskTier;
  migrationComplexity: MigrationComplexity;
  reason: string;
  savingsSummary: string;
  bundleSizeFromKb: number;
  bundleSizeToKb: number;
  memoryRssMbFrom?: number;
  memoryRssMbTo?: number;
  dependenciesSaved?: number;
  codeDiffTemplate: string;
  abstainIfSymbolsPresent?: string[];
  recommendIfSymbolsAbsent?: string[];
}

export const OPTIMIZATION_RULES: CatalogRule[] = [
  // 1. OpenCV -> OpenCV Headless (Tier 2)
  {
    id: 'rule:pypi:opencv-headless',
    ecosystem: 'python',
    heavyPackage: 'opencv-python',
    recommendedAlternative: 'opencv-python-headless',
    riskTier: 'tier2_identical_api_variant',
    migrationComplexity: 'drop-in',
    reason: 'opencv-python-headless provides the exact same computer vision APIs without bundling heavy GUI (Qt, X11, Wayland) libraries, saving ~40 MB on servers and Docker.',
    savingsSummary: '40 MB disk savings, zero system GUI library requirements',
    bundleSizeFromKb: 68000,
    bundleSizeToKb: 28000,
    dependenciesSaved: 0,
    codeDiffTemplate: '- # opencv-python in requirements.txt\n+ opencv-python-headless',
    abstainIfSymbolsPresent: ['imshow', 'waitkey', 'namedwindow', 'destroyallwindows', 'createbar'],
  },

  // 2. Requests -> HTTPX / curl-cffi (Tier 4)
  {
    id: 'rule:pypi:requests-httpx',
    ecosystem: 'python',
    heavyPackage: 'requests',
    recommendedAlternative: 'httpx',
    riskTier: 'tier4_verified_library_upgrade',
    migrationComplexity: 'drop-in',
    reason: 'httpx provides requests-compatible syntax with async/await support, HTTP/2 multiplexing, and strict type hints.',
    savingsSummary: 'Async support, HTTP/2 multiplexing, modern connection pooling',
    bundleSizeFromKb: 1800,
    bundleSizeToKb: 650,
    dependenciesSaved: 1,
    codeDiffTemplate: '- import requests\n- response = requests.get(url)\n+ import httpx\n+ response = httpx.get(url)',
  },

  // 3. Pandas -> Polars (Tier 4)
  {
    id: 'rule:pypi:pandas-polars',
    ecosystem: 'python',
    heavyPackage: 'pandas',
    recommendedAlternative: 'polars',
    riskTier: 'tier4_verified_library_upgrade',
    migrationComplexity: 'minor',
    reason: 'polars is implemented in Rust using Apache Arrow, providing 5-15x lower memory usage and multi-threaded parallel execution.',
    savingsSummary: '5-15x RAM footprint reduction, multi-threaded Rust query engine',
    bundleSizeFromKb: 34500,
    bundleSizeToKb: 26000,
    memoryRssMbFrom: 450,
    memoryRssMbTo: 85,
    dependenciesSaved: 6,
    codeDiffTemplate: '- import pandas as pd\n- df = pd.read_csv("data.csv")\n+ import polars as pl\n+ df = pl.read_csv("data.csv")',
  },

  // 4. Pytz -> Zoneinfo (Tier 3)
  {
    id: 'rule:pypi:pytz-zoneinfo',
    ecosystem: 'python',
    heavyPackage: 'pytz',
    recommendedAlternative: 'zoneinfo (stdlib)',
    riskTier: 'tier3_stdlib_refactor',
    migrationComplexity: 'drop-in',
    reason: 'Python 3.9+ includes zoneinfo in the standard library. pytz is obsolete and introduces non-standard datetime arithmetic traps.',
    savingsSummary: 'Eliminates 1 external dependency, uses IANA zoneinfo built into Python',
    bundleSizeFromKb: 540,
    bundleSizeToKb: 0,
    dependenciesSaved: 1,
    codeDiffTemplate: '- import pytz\n- tz = pytz.timezone("Europe/Istanbul")\n+ from zoneinfo import ZoneInfo\n+ tz = ZoneInfo("Europe/Istanbul")',
  },

  // 5. Standard library json -> orjson (Tier 4)
  {
    id: 'rule:pypi:json-orjson',
    ecosystem: 'python',
    heavyPackage: 'ujson',
    recommendedAlternative: 'orjson',
    riskTier: 'tier4_verified_library_upgrade',
    migrationComplexity: 'drop-in',
    reason: 'orjson is a blazingly fast Rust-powered JSON library, serializing dataclasses, numpy arrays, and datetimes natively at 10x throughput.',
    savingsSummary: '10x faster JSON serialization with native Datetime & UUID support',
    bundleSizeFromKb: 500,
    bundleSizeToKb: 280,
    codeDiffTemplate: '- import json\n- data = json.loads(payload)\n+ import orjson\n+ data = orjson.loads(payload)',
  },

  // 6. Six -> builtins (Tier 3)
  {
    id: 'rule:pypi:six-builtins',
    ecosystem: 'python',
    heavyPackage: 'six',
    recommendedAlternative: 'builtins (stdlib)',
    riskTier: 'tier3_stdlib_refactor',
    migrationComplexity: 'drop-in',
    reason: 'six is a Python 2/3 compatibility bridge. Since Python 2 was retired in 2020, six adds useless import overhead.',
    savingsSummary: 'Eliminates obsolete Python 2 compatibility shim',
    bundleSizeFromKb: 80,
    bundleSizeToKb: 0,
    dependenciesSaved: 1,
    codeDiffTemplate: '- import six\n- s = six.text_type(val)\n+ s = str(val)',
  },

  // 7. Pathlib2 -> pathlib (Tier 3)
  {
    id: 'rule:pypi:pathlib2-pathlib',
    ecosystem: 'python',
    heavyPackage: 'pathlib2',
    recommendedAlternative: 'pathlib (stdlib)',
    riskTier: 'tier3_stdlib_refactor',
    migrationComplexity: 'drop-in',
    reason: 'pathlib is built into Python 3 standard library. pathlib2 was only a backport for Python 2.',
    savingsSummary: 'Eliminates legacy Python 2 backport dependency',
    bundleSizeFromKb: 120,
    bundleSizeToKb: 0,
    dependenciesSaved: 1,
    codeDiffTemplate: '- from pathlib2 import Path\n+ from pathlib import Path',
  },

  // 8. Mock -> unittest.mock (Tier 3)
  {
    id: 'rule:pypi:mock-unittest',
    ecosystem: 'python',
    heavyPackage: 'mock',
    recommendedAlternative: 'unittest.mock (stdlib)',
    riskTier: 'tier3_stdlib_refactor',
    migrationComplexity: 'drop-in',
    reason: 'unittest.mock is built into Python 3 standard library since 3.3. The standalone mock package is redundant.',
    savingsSummary: 'Eliminates standalone mock package, uses standard library',
    bundleSizeFromKb: 110,
    bundleSizeToKb: 0,
    dependenciesSaved: 1,
    codeDiffTemplate: '- import mock\n+ from unittest import mock',
  },

  // 9. Node: Moment -> Day.js (Tier 4)
  {
    id: 'rule:npm:moment-dayjs',
    ecosystem: 'node',
    heavyPackage: 'moment',
    recommendedAlternative: 'dayjs',
    riskTier: 'tier4_verified_library_upgrade',
    migrationComplexity: 'drop-in',
    reason: 'moment.js is legacy, mutable, and huge (~290 KB minified). dayjs has an identical chaining API at only ~2 KB minified.',
    savingsSummary: 'Saves 288 KB (99% bundle reduction), immutable date parsing',
    bundleSizeFromKb: 290,
    bundleSizeToKb: 2,
    dependenciesSaved: 0,
    codeDiffTemplate: '- import moment from "moment";\n- const d = moment().format();\n+ import dayjs from "dayjs";\n+ const d = dayjs().format();',
  },

  // 10. Node: Lodash -> Lodash-es or native (Tier 4)
  {
    id: 'rule:npm:lodash-es',
    ecosystem: 'node',
    heavyPackage: 'lodash',
    recommendedAlternative: 'lodash-es',
    riskTier: 'tier4_verified_library_upgrade',
    migrationComplexity: 'drop-in',
    reason: 'lodash CommonJS bundles the entire monolithic runtime (~72 KB). lodash-es enables tree-shaking so only imported methods enter your bundle.',
    savingsSummary: 'Enables bundler tree-shaking, eliminates unused lodash utilities',
    bundleSizeFromKb: 72,
    bundleSizeToKb: 8,
    dependenciesSaved: 0,
    codeDiffTemplate: '- import _ from "lodash";\n+ import { debounce } from "lodash-es";',
  },
];

/**
 * Known mappings between PyPI package distribution names and their top-level import names.
 */
export const PYPI_TO_IMPORT_MAP: Record<string, string[]> = {
  'python-dotenv': ['dotenv'],
  'pyyaml': ['yaml'],
  'pillow': ['pil'],
  'opencv-python': ['cv2'],
  'opencv-python-headless': ['cv2'],
  'opencv-contrib-python': ['cv2'],
  'scikit-learn': ['sklearn'],
  'beautifulsoup4': ['bs4'],
  'pyopengl': ['opengl'],
  'pyzmq': ['zmq'],
  'paho-mqtt': ['paho'],
  'python-dateutil': ['dateutil'],
  'attrs': ['attr'],
  'typing-extensions': ['typing_extensions'],
  'protobuf': ['google'],
  'msgpack-python': ['msgpack'],
  'websocket-client': ['websocket'],
  'pymongo': ['bson', 'gridfs', 'pymongo'],
  'psycopg2-binary': ['psycopg2'],
  'psycopg2': ['psycopg2'],
  'mysqlclient': ['mysqldb'],
  'apache-airflow': ['airflow'],
  'pydantic-core': ['pydantic_core'],
  'pydantic-settings': ['pydantic_settings'],
};

/**
 * Reverse mappings from top-level import names to standard PyPI package distribution names.
 */
export const IMPORT_TO_PYPI_MAP: Record<string, string> = {
  'dotenv': 'python-dotenv',
  'yaml': 'pyyaml',
  'pil': 'pillow',
  'cv2': 'opencv-python',
  'sklearn': 'scikit-learn',
  'bs4': 'beautifulsoup4',
  'opengl': 'pyopengl',
  'zmq': 'pyzmq',
  'paho': 'paho-mqtt',
  'dateutil': 'python-dateutil',
  'attr': 'attrs',
  'websocket': 'websocket-client',
  'mysqldb': 'mysqlclient',
};

