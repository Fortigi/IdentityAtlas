import {
  extraAccessTitle, missingAccessTitle, overGrantTitle, heldOutsideTitle, hasCellMarkers,
} from './cellMarkers';

// Every marker an intersection cell can carry is drawn here, in ONE strip along
// the top of the cell, above the D/I/E badge — see cellMarkers.js for the
// geometry that reserves the strip and for why the markers left the corners.

// The three marks, by what they mean — the one place their colour is decided.
// `fewer` and `more` are the status tokens (warning / danger) filled rather than
// tinted, with the page surface as the glyph colour, so the mark stays legible
// in both themes; `count` is the surface itself, because it sits on a cell a
// business role may have coloured and has to read as neutral there.
//
// MatrixLegend imports `Marker` to draw its key from these same three recipes,
// so a mark in the grid and its explanation can never disagree.
export const MARKER_VARIANTS = {
  fewer: 'bg-warning text-surface',
  more: 'bg-danger text-surface',
  count: 'bg-surface text-text border border-border',
};

/**
 * One marker dot. `variant` picks the meaning (and with it the colour); `large`
 * draws the 16px version the legend lists, against the 8px one the grid packs
 * into a cell's marker strip.
 */
export function Marker({ variant, title, large = false, children, ...rest }) {
  const size = large ? 'h-4 w-4 text-5xs' : 'h-2 w-2 text-6xs';
  return (
    <span
      className={`${large ? 'inline-flex shrink-0' : 'flex'} ${size} items-center justify-center rounded-full font-bold leading-none ${MARKER_VARIANTS[variant]}`}
      title={title}
      {...rest}
    >
      {children}
    </span>
  );
}

// Keeps the three slots in place when a cell carries only some of them.
function EmptySlot() {
  return <span className="h-2 w-2" aria-hidden="true" />;
}

// Fewer than the business role assigns: the provisioning gap on a resource's
// own cell, or — on a folded role — how many of the folded resources the role
// assigns this subject does not have. One amber slot, one meaning.
function FewerMarker({ provisioningGap, missingAccessCount }) {
  if (missingAccessCount > 0) {
    return (
      <Marker variant="fewer" title={missingAccessTitle(missingAccessCount)}>
        {missingAccessCount}
      </Marker>
    );
  }
  if (provisioningGap) return <Marker variant="fewer">!</Marker>;
  return <EmptySlot />;
}

// More than the business role assigns: a standing membership where the role
// only grants eligibility, a membership held outside the role that grants the
// resource at all, or — on a folded role — how many of the folded resources this
// subject holds outside it. The folded count wins the slot when both apply; the
// cell tooltip still explains both.
function MoreMarker({ overGrant, extraAccessCount, heldOutsideCount, heldOutsideNames, heldOutsideHoldsRole }) {
  if (extraAccessCount > 0) {
    return (
      <Marker variant="more" title={extraAccessTitle(extraAccessCount)}>
        {extraAccessCount}
      </Marker>
    );
  }
  if (overGrant) {
    return <Marker variant="more" title={overGrantTitle(overGrant)}>+</Marker>;
  }
  if (heldOutsideCount > 0) {
    return (
      <Marker
        variant="more"
        title={heldOutsideTitle(heldOutsideCount, heldOutsideNames, heldOutsideHoldsRole)}
      >
        {heldOutsideCount}
      </Marker>
    );
  }
  return <EmptySlot />;
}

// How many business roles cover this cell, when more than one does. The cell's
// own tooltip names them ("Managed by: …").
function RoleCountMarker({ apCount }) {
  if (!(apCount > 1)) return <EmptySlot />;
  return <Marker variant="count">{apCount}</Marker>;
}

export default function CellMarkerStrip({
  provisioningGap, overGrant, apCount, extraAccessCount, missingAccessCount,
  heldOutsideCount, heldOutsideNames, heldOutsideHoldsRole,
}) {
  if (!hasCellMarkers({
    apCount, provisioningGap, overGrant, extraAccessCount, missingAccessCount, heldOutsideCount,
  })) {
    return null;
  }
  return (
    <span className="absolute inset-x-0 top-0 flex h-2 items-center justify-between">
      <FewerMarker provisioningGap={provisioningGap} missingAccessCount={missingAccessCount} />
      <RoleCountMarker apCount={apCount} />
      <MoreMarker
        overGrant={overGrant}
        extraAccessCount={extraAccessCount}
        heldOutsideCount={heldOutsideCount}
        heldOutsideNames={heldOutsideNames}
        heldOutsideHoldsRole={heldOutsideHoldsRole}
      />
    </span>
  );
}
