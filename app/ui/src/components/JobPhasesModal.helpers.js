// ─── JobPhasesModal — pure helpers & display config ───────────────────────────
// Value-shaping and lookup tables for the crawler job-detail modal. Kept out of
// the .jsx so each piece is a tiny, separately-testable unit and the modal's
// render function stays lean.

// Human-readable phase duration: sub-second in ms, seconds up to a minute, then
// minutes + seconds. Null/undefined renders as an em-dash.
export function fmtMs(ms) {
  if (ms == null) return '—';
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 100) / 10;
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = Math.round(s - m * 60);
  return `${m}m ${rem}s`;
}

// Text colour for the job status line — failed/completed get a semantic colour,
// everything else stays neutral. The status tokens carry their own contrast
// guarantee in both themes, so no `dark:` counterpart is written here (#1903).
const STATUS_TEXT_CLASS = {
  failed: 'text-danger',
  completed: 'text-success',
};
export function statusTextClass(status) {
  return STATUS_TEXT_CLASS[status] || 'text-text-muted';
}

// Sync-mode pill shown next to the job title, as a shared Badge variant: a full
// sync re-fetches everything and is the heavier of the two, so it wears the
// warning tint. Absent/unknown mode renders no pill.
export const SYNC_MODE_BADGES = {
  full: {
    label: 'full',
    title: 'Full sync: re-fetches everything.',
    variant: 'warning',
  },
  delta: {
    label: 'delta',
    title: 'Delta sync: fetches only what changed.',
    variant: 'neutral',
  },
};

// Status dot colour + tooltip per phase status; unknown status falls back to a
// neutral, untitled dot.
export const PHASE_DOTS = {
  ok: { cls: 'bg-success', title: 'Succeeded' },
  failed: { cls: 'bg-danger', title: 'Failed' },
  skipped: { cls: 'bg-text-muted', title: 'Skipped' },
};
export const DEFAULT_DOT = { cls: 'bg-border', title: undefined };
