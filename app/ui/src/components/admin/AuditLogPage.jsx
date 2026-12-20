// Admin → Audit Log: who signed in and what they did.
//
// Two views on the same log: Users (who was active, most active first) and
// Timeline (every event, newest first). Picking a user in either view opens the
// timeline for that person. Above both: what is recorded and for how long.
import { useState } from 'react';
import Button from '@ui/components/ui/Button';
import { buttonClass } from '@ui/components/ui/buttonStyles';
import AuditLogSettings from './auditLog/AuditLogSettings';
import AuditTimeline from './auditLog/AuditTimeline';
import AuditUsers from './auditLog/AuditUsers';

const VIEWS = [
  { key: 'timeline', label: 'Timeline' },
  { key: 'users', label: 'Users' },
];

export default function AuditLogPage() {
  const [view, setView] = useState('timeline');
  const [user, setUser] = useState(null);
  const [days, setDays] = useState(30);
  // Bumped by Refresh and by a settings save, so both views fetch again.
  const [refresh, setRefresh] = useState(0);

  const pickUser = (name) => { setUser(name); setView('timeline'); };

  return (
    <div className="space-y-4">
      <AuditLogSettings onSaved={() => setRefresh(n => n + 1)} />

      <div className="flex items-center justify-between">
        <div role="tablist" aria-label="Audit log view" className="inline-flex rounded border border-border overflow-hidden">
          {VIEWS.map(v => (
            <button
              key={v.key}
              type="button"
              role="tab"
              aria-selected={view === v.key}
              onClick={() => setView(v.key)}
              className={buttonClass(view === v.key ? 'primary' : 'ghost', 'segment')}
            >
              {v.label}
            </button>
          ))}
        </div>
        <Button variant="secondary" onClick={() => setRefresh(n => n + 1)}>
          Refresh
        </Button>
      </div>

      {view === 'timeline'
        ? <AuditTimeline user={user} onUserChange={setUser} refresh={refresh} />
        : <AuditUsers key={refresh} days={days} onDaysChange={setDays} onPickUser={pickUser} />}
    </div>
  );
}
