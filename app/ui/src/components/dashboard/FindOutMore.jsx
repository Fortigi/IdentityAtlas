// "Find out more" — the bottom of the Home page: the documentation, the
// website, GitHub and how to report an issue, plus the running version and
// what is new in it. The docs links follow the running version (docsUrl).

import { docsUrl } from '@ui/utils/docsUrl';

const GITHUB_BASE = 'https://github.com/Fortigi/IdentityAtlas';
const WEBSITE_URL = 'https://identityatlas.io';

// A release (Major.Minor.Patch.0, small 3rd segment) links its own CHANGES.md;
// an edge build (date as 3rd segment) and an unknown version link main's.
function changesUrl(v) {
  if (v) {
    const parts = v.split('.');
    if (parts.length === 4 && parseInt(parts[2], 10) < 10000) {
      return `${GITHUB_BASE}/blob/v${parts[0]}.${parts[1]}.${parts[2]}/CHANGES.md`;
    }
  }
  return `${GITHUB_BASE}/blob/main/CHANGES.md`;
}

function Card({ href, title, children }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className="flex flex-col gap-1.5 rounded-xl border border-gray-200 bg-white p-4 transition-colors hover:border-blue-400 dark:border-gray-700 dark:bg-gray-800 dark:hover:border-blue-500">
      <span className="text-base font-semibold text-blue-700 dark:text-blue-400">{title}</span>
      <span className="text-sm text-gray-600 dark:text-gray-400">{children}</span>
    </a>
  );
}

const SMALL_LINK = 'text-blue-700 hover:underline dark:text-blue-400';

export default function FindOutMore({ version }) {
  const v = version?.version;
  return (
    <section aria-labelledby="find-out-more" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="find-out-more" className="text-lg font-bold text-gray-900 dark:text-white">Find out more</h2>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Version <span className="font-mono text-gray-900 dark:text-white">{v ? `v${v}` : 'unknown'}</span>
          {' · '}<a href={changesUrl(v)} target="_blank" rel="noopener noreferrer" className={SMALL_LINK}>What is new</a>
        </p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-3">
        <Card href={docsUrl(v)} title="Documentation">How to connect systems, read the matrix and set up reviews.</Card>
        <Card href={WEBSITE_URL} title="Website">identityatlas.io: what Identity Atlas is, with videos.</Card>
        <Card href={GITHUB_BASE} title="GitHub">The source code and every release.</Card>
        <Card href={docsUrl(v, '/contributing/report-an-issue/')} title="Report an issue">
          Bugs and feature requests go on the public tracker, so others can follow along.
        </Card>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <a href={`${GITHUB_BASE}/releases`} target="_blank" rel="noopener noreferrer" className={SMALL_LINK}>Releases</a>
        <a href={`${GITHUB_BASE}/blob/main/LICENSE`} target="_blank" rel="noopener noreferrer" className={SMALL_LINK}>License</a>
        <a href={docsUrl(v, '/contributing/contribute/')} target="_blank" rel="noopener noreferrer" className={SMALL_LINK}>Contribute</a>
        <span className="text-gray-600 dark:text-gray-400">
          Created by <a href="https://www.fortigi.nl" target="_blank" rel="noopener noreferrer" className={SMALL_LINK}>Maatschap Fortigi</a>
        </span>
      </p>
    </section>
  );
}
