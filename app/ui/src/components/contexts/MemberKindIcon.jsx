import { memberKindLook } from '@ui/utils/contextStyles';

// The small icon of a kind of member (person, account, resource), in the colour
// the access graph uses for it. Decorative: the words next to it say the kind.
export default function MemberKindIcon({ kind, className = 'h-3.5 w-3.5' }) {
  const look = memberKindLook(kind);
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" data-kind={kind} className={`${className} shrink-0 ${look.text}`}>
      <path d={look.icon} />
    </svg>
  );
}
