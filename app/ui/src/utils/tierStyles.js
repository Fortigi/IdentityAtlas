// Risk-tier presentation, declared once for the whole UI.
//
// The class strings name the `tier-*` entries of the categorical palette in
// `src/index.css` (#1904) — recolour a tier THERE, not here. Each key is one
// utility so a consumer can take the fill without the label. The tokens are
// theme-aware (index.css re-points them under .dark), so no key needs a dark:
// companion.
//
// Two tiers of saturation per hue, because the Style Guide (§ saturation) picks
// saturation by how much area the colour covers: `dot` is the thin-mark colour
// (the swatch beside a badge, a 2px rule) and stays saturated, while
// TIER_BAR_COLORS below is the soft fill a solid block of colour uses. A score
// bar painted from `dot` reads as "hard" next to everything else — don't reuse
// one for the other.
//
// `avatar` is an inline style (a background set in code), so it names the
// tier's mark token as a CSS variable instead of a class.
export const TIER_STYLES = {
  Critical: { bg: 'bg-tier-critical-soft', text: 'text-tier-critical-ink', border: 'border-tier-critical-edge', dot: 'bg-tier-critical-mark', avatar: 'var(--color-tier-critical-mark)' },
  High:     { bg: 'bg-tier-high-soft',     text: 'text-tier-high-ink',     border: 'border-tier-high-edge',     dot: 'bg-tier-high-mark',     avatar: 'var(--color-tier-high-mark)' },
  Medium:   { bg: 'bg-tier-medium-soft',   text: 'text-tier-medium-ink',   border: 'border-tier-medium-edge',   dot: 'bg-tier-medium-mark',   avatar: 'var(--color-tier-medium-mark)' },
  Low:      { bg: 'bg-tier-low-soft',      text: 'text-tier-low-ink',      border: 'border-tier-low-edge',      dot: 'bg-tier-low-mark',      avatar: 'var(--color-tier-low-mark)' },
  Minimal:  { bg: 'bg-tier-minimal-soft',  text: 'text-tier-minimal-ink',  border: 'border-tier-minimal-edge',  dot: 'bg-tier-minimal-mark',  avatar: 'var(--color-tier-minimal-mark)' },
  None:     { bg: 'bg-tier-none-soft',     text: 'text-tier-none-ink',     border: 'border-tier-none-edge',     dot: 'bg-tier-none-mark',     avatar: 'var(--color-tier-none-mark)' },
};

// Soft (-400) tier fills for any solid block painted per tier — a score bar, a
// distribution bar, a legend swatch beside one. They still read as a severity
// ramp (red → orange → yellow → blue → grey) without the hard 500-tier block.
// Every risk bar in the app reads from here, so a bar on one screen can never
// drift from the same tier's bar on another.
export const TIER_BAR_COLORS = {
  Critical: 'var(--cat-tier-critical-bar)',
  High: 'var(--cat-tier-high-bar)',
  Medium: 'var(--cat-tier-medium-bar)',
  Low: 'var(--cat-tier-low-bar)',
  Minimal: 'var(--cat-tier-minimal-bar)',
  None: 'var(--cat-tier-none-bar)',
};

// The fill a tier's bar is painted with, falling back to the `None` grey for an
// unscored or unknown tier.
export function tierBarColor(tier) {
  return TIER_BAR_COLORS[tier] || TIER_BAR_COLORS.None;
}

// Returns combined bg+text Tailwind classes for a tier badge, in either theme.
export function tierClass(tier) {
  const s = TIER_STYLES[tier];
  if (!s) return '';
  return `${s.bg} ${s.text}`;
}
