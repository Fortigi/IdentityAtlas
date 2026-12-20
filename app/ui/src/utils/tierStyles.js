// Risk-tier presentation, declared once for the whole UI.
//
// The class strings name the `tier-*` entries of the categorical palette in
// `src/index.css` (#1904) — recolour a tier THERE, not here. Each key is one
// utility so a consumer can take the fill without the label, and each light
// class has its `dark*` companion because the map is applied raw.
//
// Two tiers of saturation per hue, because the Style Guide (§ saturation) picks
// saturation by how much area the colour covers: `dot` is the thin-mark colour
// (the swatch beside a badge, a 2px rule) and stays saturated, while
// TIER_BAR_COLORS below is the soft fill a solid block of colour uses. A score
// bar painted from `dot` reads as "hard" next to everything else — don't reuse
// one for the other.
//
// The five inline hexes per tier (`avatar`, `box`/`boxBorder` and their dark
// counterparts) are colours set in code rather than class strings; they move
// onto tokens with the rest of the inline palettes in #1905.
export const TIER_STYLES = {
  Critical: { bg: 'bg-tier-critical-soft', text: 'text-tier-critical-ink', border: 'border-tier-critical-edge', dot: 'bg-tier-critical-mark', avatar: '#ef4444', box: '#fef2f2', boxBorder: '#fca5a5',  darkBg: 'dark:bg-tier-critical-soft-dark/40', darkText: 'dark:text-tier-critical-ink-dark', darkBorder: 'dark:border-tier-critical-edge-dark', darkBox: '#450a0a', darkBoxBorder: '#7f1d1d' },
  High:     { bg: 'bg-tier-high-soft',     text: 'text-tier-high-ink',     border: 'border-tier-high-edge',     dot: 'bg-tier-high-mark',     avatar: '#f97316', box: '#fff7ed', boxBorder: '#fdba74',  darkBg: 'dark:bg-tier-high-soft-dark/40',     darkText: 'dark:text-tier-high-ink-dark',     darkBorder: 'dark:border-tier-high-edge-dark',     darkBox: '#431407', darkBoxBorder: '#7c2d12' },
  Medium:   { bg: 'bg-tier-medium-soft',   text: 'text-tier-medium-ink',   border: 'border-tier-medium-edge',   dot: 'bg-tier-medium-mark',   avatar: '#eab308', box: '#fefce8', boxBorder: '#fde047',  darkBg: 'dark:bg-tier-medium-soft-dark/40',   darkText: 'dark:text-tier-medium-ink-dark',   darkBorder: 'dark:border-tier-medium-edge-dark',   darkBox: '#422006', darkBoxBorder: '#713f12' },
  Low:      { bg: 'bg-tier-low-soft',      text: 'text-tier-low-ink',      border: 'border-tier-low-edge',      dot: 'bg-tier-low-mark',      avatar: '#3b82f6', box: '#eff6ff', boxBorder: '#93c5fd',  darkBg: 'dark:bg-tier-low-soft-dark/40',      darkText: 'dark:text-tier-low-ink-dark',      darkBorder: 'dark:border-tier-low-edge-dark',      darkBox: '#0c1a2e', darkBoxBorder: '#1e3a5f' },
  Minimal:  { bg: 'bg-tier-minimal-soft',  text: 'text-tier-minimal-ink',  border: 'border-tier-minimal-edge',  dot: 'bg-tier-minimal-mark',  avatar: '#9ca3af', box: '#f9fafb', boxBorder: '#d1d5db',  darkBg: 'dark:bg-tier-minimal-soft-dark',     darkText: 'dark:text-tier-minimal-ink-dark',  darkBorder: 'dark:border-tier-minimal-edge-dark',  darkBox: '#1f2937', darkBoxBorder: '#374151' },
  None:     { bg: 'bg-tier-none-soft',     text: 'text-tier-none-ink',     border: 'border-tier-none-edge',     dot: 'bg-tier-none-mark',     avatar: '#d1d5db', box: '#f3f4f6', boxBorder: '#e5e7eb',  darkBg: 'dark:bg-tier-none-soft-dark',        darkText: 'dark:text-tier-none-ink-dark',     darkBorder: 'dark:border-tier-none-edge-dark',     darkBox: '#111827', darkBoxBorder: '#1f2937' },
};

// Soft (-400) tier fills for any solid block painted per tier — a score bar, a
// distribution bar, a legend swatch beside one. They still read as a severity
// ramp (red → orange → yellow → blue → grey) without the hard 500-tier block.
// Every risk bar in the app reads from here, so a bar on one screen can never
// drift from the same tier's bar on another.
export const TIER_BAR_COLORS = {
  Critical: '#f87171', High: '#fb923c', Medium: '#facc15', Low: '#60a5fa', Minimal: '#9ca3af', None: '#e5e7eb',
};

// The fill a tier's bar is painted with, falling back to the `None` grey for an
// unscored or unknown tier.
export function tierBarColor(tier) {
  return TIER_BAR_COLORS[tier] || TIER_BAR_COLORS.None;
}

// Returns combined bg+text Tailwind classes for a tier badge, including dark variants.
export function tierClass(tier) {
  const s = TIER_STYLES[tier];
  if (!s) return '';
  return `${s.bg} ${s.text} ${s.darkBg} ${s.darkText}`;
}

// Returns inline style object for box/card uses, respecting dark mode.
export function tierBoxStyle(tier, isDark) {
  const s = TIER_STYLES[tier] || TIER_STYLES.None;
  return isDark
    ? { backgroundColor: s.darkBox, borderColor: s.darkBoxBorder }
    : { backgroundColor: s.box, borderColor: s.boxBorder };
}
