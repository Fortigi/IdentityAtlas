// The parts of docs-screenshots.mjs that need no browser: which documentation
// screenshot a changed file maps to, and how two images are compared.

// Screenshot name -> the changed paths that can alter that page.
export const TARGET_PATTERNS = {
  dashboard: /\/[Dd]ashboard/,
  contexts: /\/[Cc]ontext/,
  matrix: /\/(?:\w*Matrix|matrix)/,
  crawlers: /\/[Cc]rawler|^tools\/crawlers\//,
  'user-detail': /\/(accessGraph|[A-Za-z]*DetailPage|[A-Za-z]*Relationships)/,
};

const SELF = /^app\/ui\/scripts\/docs-screenshots(\.lib)?\.mjs$/;

// Names of the screenshots to compare for a list of changed files. Only UI and
// crawler source counts, never a test; a change to this script compares all.
export function selectTargets(files, patterns = TARGET_PATTERNS) {
  if (files.some(f => SELF.test(f))) return Object.keys(patterns);
  const source = files.filter(f =>
    (f.startsWith('app/ui/src/') || f.startsWith('tools/crawlers/')) && !f.includes('.test.'));
  return Object.keys(patterns).filter(name => source.some(f => patterns[name].test(f)));
}

// Compares two RGBA buffers of the same size. Returns the percentage of pixels
// that differ by more than 32 on any colour channel, and turns `b` into the
// diff image: changed pixels pink, the rest faded.
// Runs inside the browser page as well, so it must not use anything outside itself.
export function compare(a, b) {
  let changed = 0;
  for (let i = 0; i < a.length; i += 4) {
    const delta = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i+1] - b[i+1]), Math.abs(a[i+2] - b[i+2]));
    if (delta > 32) {
      changed++;
      b[i] = 255;
      b[i+1] = 0;
      b[i+2] = 100;
    } else {
      b[i+3] = 60;
    }
  }
  return 400 * changed / a.length;
}
