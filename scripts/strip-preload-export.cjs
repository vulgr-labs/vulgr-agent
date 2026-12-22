const fs = require('fs');
const path = require('path');

const preloadDist = path.join(__dirname, '..', 'dist', 'electron', 'preload.js');

if (fs.existsSync(preloadDist)) {
  const content = fs.readFileSync(preloadDist, 'utf8');
  if (/^export\s*\{\s*\};?\s*$/m.test(content)) {
    const cleaned = content.replace(/^export\s*\{\s*\};?\r?\n?/gm, '');
    fs.writeFileSync(preloadDist, cleaned, 'utf8');
    console.log('[strip-preload-export] Stripped "export {};" from dist/electron/preload.js');
  }
}
