// The "needs attention" list behind the "!" on the Home page: the server's
// items (/api/admin/dashboard-attention) plus the one the browser already knows
// from /api/version — a docker-compose file older than the image expects.
// Pure helpers, so each line of text is testable without a mounted page.

import { formatRelativeTime } from '@ui/utils/formatters';

export const COMPOSE_COMMAND = 'curl -O https://raw.githubusercontent.com/Fortigi/IdentityAtlas/main/docker-compose.prod.yml';

export function composeItem(version) {
  if (!version?.composeFileOutdated) return null;
  return {
    kind: 'compose-outdated',
    severity: 'warning',
    title: 'Your docker-compose file is outdated',
    body: `The running image expects compose file version ${version.minComposeFileVersion}, yours is ${version.composeFileVersion || 'unknown'}. Download the latest one to get new settings and security fixes:`,
    command: COMPOSE_COMMAND,
  };
}

export function attentionItems(serverItems, version) {
  return [...(serverItems || []), composeItem(version)].filter(Boolean);
}

// "about 3 hours", "2 days" — how far behind a late crawler is.
export function overdueText(minutes) {
  if (minutes < 90) return `${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `about ${hours} hours`;
  return `${Math.round(hours / 24)} days`;
}

// The grey line under an item's title.
export function itemSubline(item) {
  switch (item.kind) {
    case 'crawler-failed':
      return item.since ? `Failed ${formatRelativeTime(item.at)}. Last good run ${formatRelativeTime(item.since)}.` : `Failed ${formatRelativeTime(item.at)}. It has not run successfully yet.`;
    case 'crawler-late':
      return item.at
        ? `${overdueText(item.lateMinutes)} overdue. Last started ${formatRelativeTime(item.at)}.`
        : `${overdueText(item.lateMinutes)} overdue. It has never started.`;
    case 'jobs-waiting':
      return `Waiting since ${formatRelativeTime(item.at)}. Is the worker running?`;
    case 'plugin-failed':
    case 'linking-failed':
      return `Failed ${formatRelativeTime(item.at)}.`;
    default:
      return item.body || null;
  }
}

const ACTION_LABELS = {
  'admin?sub=crawlers': 'Open crawlers',
  'admin?sub=plugins': 'Open context plugins',
  'admin?sub=account-linking': 'Open account linking',
};

// What the item's link says and opens, or null when the caller may not open
// the settings behind it (they still see what went wrong).
export function itemAction(item, canOpen) {
  if (!item.target || !canOpen(item.target.permission)) return null;
  return { label: ACTION_LABELS[item.target.page] || 'Open', page: item.target.page };
}

export function markerLabel(count) {
  return count === 1 ? '1 needs attention' : `${count} need attention`;
}
