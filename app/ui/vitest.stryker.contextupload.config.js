// GENERATED from stryker.contextupload.config.json by `npm run mutation-scopes:generate`
// (app/api). Do not edit: that file's `tests` list is the one declaration of what
// runs against its `mutate` list, and its `tests_comment` says why.
//
// A narrow include, not a growing exclude list: Stryker runs in a sandbox copy of
// app/ui, where a test reading files outside it fails the dry run, and an
// excluded test that was some mutant's only killer would read as a false survivor.
//
// Standalone rather than spreading vite.config.js: its include reaches
// ../../tools/crawlers/**, outside the sandbox, and its tailwind plugin is a
// build concern the mutation run does not need.
//
// '@crawlers' IS carried over, because a src/ module reads the closed
// vocabularies from it (utils/principalTypeRegistry.js). Resolved by walking
// up to the checkout root rather than by counting directories: Stryker runs
// in app/ui/.stryker-tmp/sandbox-*/, where a counted ../../tools/crawlers
// lands inside the sandbox and the import fails the dry run (#1879).

import { existsSync } from 'fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

const checkoutRoot = (dir) => {
  for (;;) {
    if (existsSync(path.join(dir, 'setup', 'IdentityAtlas.psd1'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('No Identity Atlas checkout at or above ' + import.meta.dirname);
    dir = parent;
  }
};

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@ui': path.resolve(import.meta.dirname, 'src'),
      '@crawlers': path.join(checkoutRoot(import.meta.dirname), 'tools', 'crawlers'),
    },
  },
  test: {
    include: [
      'src/components/contexts/upload/uploadMapping.helpers.test.js',
      'src/components/contexts/upload/arrangeBy.helpers.test.js',
      'src/components/contexts/groupedUnits.helpers.test.js',
      'src/components/contexts/upload/UploadArrangeBy.mount.test.jsx',
      'src/components/contexts/upload/UploadListFlow.mount.test.jsx',
      'src/components/contexts/upload/deleteList.helpers.test.js',
      'src/components/ContextsPage.mount.test.jsx',
      'src/components/matrix/contextRolePicker.helpers.test.js',
      'src/components/matrix/ContextRolePicker.mount.test.jsx',
      'src/components/ui/Modal.focus.mount.test.jsx',
      'src/components/contextOwner/projectAccess.helpers.test.js',
      'src/components/contextOwner/ProjectAccess.mount.test.jsx',
    ],
    exclude: ['**/node_modules/**'],
    // As in vite.config.js: utils/themeTokens.js reads `index.css?raw`.
    css: { include: [/\.css\?raw$/] },
  },
});
