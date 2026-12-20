// Accountable or Responsible, as a small badge beside what someone answers for —
// a context in the owner's list, a business role under its portfolio.

const ROLE_BADGE = {
  Accountable: 'bg-info/10 text-info border-info/30',
  Responsible: 'bg-surface-raised text-text border-border',
};

export default function RoleBadge({ role }) {
  return (
    <span className={`shrink-0 text-3xs px-1.5 py-0.5 rounded border ${ROLE_BADGE[role] || ROLE_BADGE.Responsible}`}>
      {role}
    </span>
  );
}
