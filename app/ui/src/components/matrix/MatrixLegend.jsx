import { MembershipBadge, BusinessRoleBadge } from './MatrixBadges';
import { AP_COLORS } from '@ui/utils/colors';
import { Marker } from './CellMarkerStrip';

// On-screen key for the matrix. The grid encodes everything as single colored
// letters (D/I/E/O), AP-tinted backgrounds, a count bubble, and a gap marker —
// none of which is explained anywhere in the app (the only legend used to live
// inside the Excel export). This renders that key inline, reusing the exact
// TYPE_COLORS swatches the cells use so it can never drift.

// The matrix shows only HOW access is held. Source-attribute types collapse
// onto these in MatrixView (business role / OAuth2 grant / direct app role →
// Direct; app role via group → Indirect), so the legend only lists the three
// real badges. Ownership is no longer a badge — it is its own resource
// (resourceType='GroupOwnership') shown as a normal row. Whether access is
// governed is shown by the cell colour below.
const TYPE_LABELS = [
  ['Direct', 'Direct membership'],
  ['Indirect', 'Indirect (via a nested resource)'],
  ['Eligible', 'Eligible — just-in-time access'],
];


// The marker entries that exist only in a matrix showing business roles as
// foldable rows: the over-grant mark, the "held outside governance" count, a
// folded role's two tallies, and the BR chips. Without that layer the grid can
// never draw any of them, so listing them would be a key to symbols that aren't
// there.
// One row of the key: the mark (or chip) on the left, what it means on the right.
function LegendRow({ children, mark }) {
  return (
    <div className="flex items-center gap-1.5">
      {mark}
      <span className="text-text">{children}</span>
    </div>
  );
}

function BusinessRoleRowMarkers() {
  return (
    <>
      <LegendRow mark={<Marker variant="more" large aria-hidden="true">+</Marker>}>
        Right — <span className="font-medium">More than the role assigns</span>: the business role grants just-in-time (Eligible) access here, but the subject holds a standing membership.
      </LegendRow>
      <LegendRow mark={<Marker variant="more" large aria-hidden="true">1</Marker>}>
        Right — <span className="font-medium">held outside business-role governance</span>: a business role hands this resource out, but no business role assigns it to this subject — they hold it by some other route. The number counts the roles that grant it; the tooltip names them and says whether the subject holds one of them.
      </LegendRow>
      <LegendRow mark={<Marker variant="more" large aria-hidden="true">3</Marker>}>
        On a <span className="font-medium">folded business role</span>, right — more is handed out below than the role hands out: the number counts the folded resources this subject holds that the role does not account for. Fold a role and the marks on the rows it hides roll up into this one.
      </LegendRow>
      <LegendRow mark={<Marker variant="fewer" large aria-hidden="true">2</Marker>}>
        On a <span className="font-medium">folded business role</span>, left — <span className="font-medium">fewer</span>: the number counts the folded resources the role assigns this subject but they do not have. A subject can carry both counts at once.
      </LegendRow>
      <LegendRow mark={<BusinessRoleBadge />}>
        This resource is <span className="font-medium">also granted by another business role</span>, so it has a row under that role too. Hover the chip for the role&apos;s name; click it to open the role.
      </LegendRow>
      <LegendRow mark={<BusinessRoleBadge label="BR+2" />}>
        A resource granted by <span className="font-medium">more than one business role</span> is shown under every one of them, and each of its rows counts the others — so folding one role removes only that role&apos;s copy and the rest stay where they are.
      </LegendRow>
    </>
  );
}

// The legend's content only. It opens as a popover from the "?" button in the
// grid's top-left corner (GridCornerControls → MatrixLegendButton) instead of
// occupying a full-width bar above the grid.
export default function MatrixLegend({ showBusinessRoles = false }) {
  return (
    <div className="flex flex-col gap-3 text-xs">
      {/* Membership-type badges */}
      <div>
        <div className="mb-1 text-text-muted">Cell badges — how the access is held</div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
          {TYPE_LABELS.map(([type, label]) => (
            <LegendRow key={type} mark={<MembershipBadge type={type} decorative />}>{label}</LegendRow>
          ))}
        </div>
      </div>

      {/* Background / markers */}
      <div className="flex flex-col gap-1 border-t border-border pt-2">
        {/* The example swatch is the AP band's first colour, as the band itself
            draws it — not a hex of its own (#1905). */}
        <LegendRow mark={<span className="inline-block w-4 h-4 rounded-sm border border-border shrink-0" style={{ backgroundColor: AP_COLORS[0] }} aria-hidden="true" />}>
          Coloured cell = membership is <span className="font-medium">governed</span> by a business role (the colour matches its column).
        </LegendRow>
        <div className="text-text-muted pt-1">
          Markers sit in a strip along the top of a cell, above its badge — always in the same
          places: <span className="font-medium">left</span> = fewer than the business role
          assigns, <span className="font-medium">centre</span> = how many roles cover the cell
          {showBusinessRoles && <>, <span className="font-medium">right</span> = more than the role assigns</>}.
        </div>
        <LegendRow mark={<Marker variant="count" large aria-hidden="true">2</Marker>}>
          Centre — covered by more than one business role (the number shows how many; the cell&apos;s tooltip names them).
        </LegendRow>
        <LegendRow mark={<Marker variant="fewer" large aria-hidden="true">!</Marker>}>
          Left — <span className="font-medium">Provisioning gap</span>: a business role expects this membership but the user doesn&apos;t have it.
        </LegendRow>
        {showBusinessRoles && <BusinessRoleRowMarkers />}
      </div>
    </div>
  );
}
