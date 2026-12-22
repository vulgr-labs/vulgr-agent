export type RiskTier =
  | 'tier1_dead_dependency'
  | 'tier2_identical_api_variant'
  | 'tier3_stdlib_refactor'
  | 'tier4_verified_library_upgrade';

export type MigrationComplexity = 'drop-in' | 'minor' | 'major';

export interface CodeDiff {
  original: string;
  suggested: string;
}

export interface SavingsEstimate {
  bundleSizeFromKb?: number;
  bundleSizeToKb?: number;
  sizeSavedPercent?: number;
  memoryRssMbFrom?: number;
  memoryRssMbTo?: number;
  dependenciesSaved?: number;
  summary: string;
}

export interface OptimizationRecommendation {
  heavyPackage: string;
  recommendedAlternative: string;
  riskTier: RiskTier;
  migrationComplexity: MigrationComplexity;
  reason: string;
  codeDiff?: CodeDiff;
  savings: SavingsEstimate;
  affectedFiles?: string[];
}

export interface OptimizationAbstention {
  package: string;
  evaluatedAlternative: string;
  reason: string;
  signals?: string[];
}

export interface DeadDependency {
  package: string;
  manifestFile: string;
}

export interface GhostDependency {
  package: string;
  occurrences: number;
  files: string[];
}

export interface ProjectAuditResult {
  projectPath: string;
  ecosystem: 'python' | 'node';
  scannedFilesCount: number;
  manifestFiles: string[];
  declaredDependencies: string[];
  importedLibraries: string[];
  deadDependencies: DeadDependency[];
  ghostDependencies: GhostDependency[];
  recommendations: OptimizationRecommendation[];
  abstentions: OptimizationAbstention[];
  summary: {
    totalOptimizationsFound: number;
    deadCount: number;
    ghostCount: number;
    potentialSizeSavingsKb: number;
  };
}
