import type React from 'react';

/**
 * What the Vulgr Team package's renderer entry exports. Core imports it as `@vulgr/team-ui`;
 * Vite resolves that to the package when the build has it and to ./stub.tsx otherwise, so the
 * stub and the package must export exactly these names.
 */
export interface TeamUiModule {
  /** True only in the package. */
  teamUiAvailable: boolean;
  /** Settings > Plan. */
  TeamSettingsSection: React.FC;
  /** Next to your name in the sidebar (e.g. a plan badge); null when there is nothing to show. */
  TeamAccountBadge: React.FC<{ className?: string }>;
}
