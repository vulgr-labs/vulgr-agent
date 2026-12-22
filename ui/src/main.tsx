/**
 * UI Entry Point
 *
 * Bootstraps the React DOM application tree into `#root`.
 *
 * Render Tree:
 *   ReactDOM.createRoot(#root)
 *     └── React.StrictMode
 *         └── ThemeProvider (theme context / dark mode)
 *             └── I18nProvider (internationalization context)
 *                 └── TooltipProvider (radix-ui tooltip context)
 *                     ├── App
 *                     ├── Toaster (sonner toast notifications)
 *                     └── UpdateNotifier (auto-updater notifications)
 *
 * Pre-render Execution Order:
 *   1. storageMigration.ts: Migrates legacy localStorage keys prior to component mount.
 *   2. smoke.ts: Diagnostic self-tests for browser runtime APIs.
 *   3. errorReporting.ts: Global window error and unhandled rejection listeners.
 */

// Must run before any module reads saved settings.
import './storageMigration.js';

import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App.js';
import { Toaster } from '@/components/ui/sonner.js';
import { UpdateNotifier } from '@/components/UpdateNotifier.js';
import { TooltipProvider } from '@/components/ui/tooltip.js';
import { I18nProvider } from './i18n/index.js';
import { ThemeProvider } from './theme.js';
import { ProfileProvider } from './profile.js';
import { WallpaperLayer } from './components/WallpaperLayer.js';
import './styles/index.css';
import './smoke.js';
import './errorReporting.js';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <ProfileProvider>
        <I18nProvider>
          <TooltipProvider>
            <WallpaperLayer />
            <App />
            <Toaster />
            <UpdateNotifier />
          </TooltipProvider>
        </I18nProvider>
      </ProfileProvider>
    </ThemeProvider>
  </React.StrictMode>
);
