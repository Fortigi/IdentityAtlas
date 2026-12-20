// Add Crawler → Select Type, plus the Experimental badge shared with the
// configured-crawler cards.
//
// Deliberately its own file: CrawlersPage eagerly globs every crawler's
// Summary.jsx, which the test runner cannot transform (tools/crawlers/ has no
// node_modules of its own), so anything importing CrawlersPage is unmountable
// in a unit test. This module pulls only plain-JS crawler metadata.
import { selectableCrawlerTypes } from '@ui/utils/crawlerMetaRegistry';
import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';

// Marks a crawler type that is built and tested but only lightly exercised
// against real-world endpoints. Shown on the type picker and on the card of any
// configured experimental crawler, so it is never a surprise what you are running.
export function ExperimentalBadge() {
  return (
    <Badge
      variant="warning"
      title="Experimental — built and tested, but not yet proven against many real-world endpoints"
    >
      Experimental
    </Badge>
  );
}

// `experimentalEnabled` is the live `experimentalCrawlers` feature flag: while it
// is off, crawler types marked experimental are not offered here at all. The same
// rule is enforced server-side in routes/jobs/configs.js — this is not the gate,
// it's the part the operator sees.
// `types` defaults to the live registry; it is injectable so a test can cover the
// not-yet-available tiles, which no shipped crawler currently produces.
export default function SelectType({ onSelect, onCancel, experimentalEnabled, types }) {
  const offered = types ?? selectableCrawlerTypes(experimentalEnabled);
  return (
    <div className="mb-6 p-5 bg-surface border border-border rounded-lg">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-text">Add Crawler — Select Type</h3>
        <Button variant="link" size="lg" onClick={onCancel}>Cancel</Button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {offered.map(t => (
          <button
            key={t.id}
            onClick={() => t.available && onSelect(t.id)}
            disabled={!t.available}
            className={`flex flex-col items-start p-4 rounded-lg border-2 text-left transition-all ${
              t.available
                ? 'border-border hover:border-primary hover:shadow-md cursor-pointer'
                : 'border-border opacity-50 cursor-not-allowed'
            }`}
          >
            <span className="font-semibold text-text">{t.name}</span>
            <span className="text-sm text-text-muted mt-1">{t.description}</span>
            <span className="mt-2 flex flex-wrap gap-1">
              {t.experimental && <ExperimentalBadge />}
              {t.comingSoon && <Badge>Coming soon</Badge>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
