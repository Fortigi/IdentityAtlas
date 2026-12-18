// Admin → Audit Log → what is recorded, and for how long.
//
// The level is the switch between "only sign-ins and changes" and "also what
// people view"; GET/PUT /api/admin/audit-log/settings.
import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import Select from '@ui/components/inputs/Select';
import { LEVEL_HINTS, LEVEL_LABELS, validRetention } from './auditLog.helpers';

const INPUT = 'px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-200';

export default function AuditLogSettings({ onSaved }) {
  const { authFetch } = useAuth();
  const { data, loading, error } = useFetch('/api/admin/audit-log/settings', { authFetch });
  const [saved, setSaved] = useState(null);
  const [level, setLevel] = useState('');
  const [days, setDays] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  // Seed the form from the fetch during render (not in an effect).
  const [seeded, setSeeded] = useState(null);
  if (data && data !== seeded) {
    setSeeded(data);
    setSaved(data);
    setLevel(data.level);
    setDays(String(data.retentionDays));
  }

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const r = await authFetch('/api/admin/audit-log/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level, retentionDays: Number(days) }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setMessage({ ok: false, text: j.error || `Could not save (HTTP ${r.status})` });
        return;
      }
      setSaved(j);
      setMessage({ ok: true, text: 'Saved' });
      onSaved?.(j);
    } finally {
      setSaving(false);
    }
  };

  const dirty = saved != null && (saved.level !== level || String(saved.retentionDays) !== days);
  const levels = data?.levels || Object.keys(LEVEL_LABELS);

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-5">
      <h4 className="font-semibold text-gray-900 dark:text-white mb-1">What is recorded</h4>
      {error && <p className="text-sm text-red-700 dark:text-red-300">Could not load the settings ({error.message}).</p>}
      <div className="flex flex-wrap items-end gap-3 mt-3">
        <div>
          <label htmlFor="audit-level" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Record</label>
          <Select id="audit-level" value={level} onChange={e => setLevel(e.target.value)} disabled={loading || !saved} className={INPUT} wrapperClassName="w-96 max-w-full">
            {levels.map(l => <option key={l} value={l}>{LEVEL_LABELS[l] || l}</option>)}
          </Select>
        </div>
        <div>
          <label htmlFor="audit-retention" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Keep for (days)</label>
          <input id="audit-retention" type="number" min="0" max="3650" value={days} onChange={e => setDays(e.target.value)} disabled={loading || !saved} className={`${INPUT} w-28`} />
        </div>
        <button
          type="button"
          onClick={save}
          disabled={!dirty || !validRetention(days) || saving}
          className="px-4 py-1.5 text-sm font-medium rounded bg-blue-600 text-white hover:bg-blue-700 disabled:bg-gray-300 dark:disabled:bg-gray-600 disabled:text-gray-500 dark:disabled:text-gray-400"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
        {message && (
          <span role="status" className={`text-sm ${message.ok ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>{message.text}</span>
        )}
      </div>
      {level && <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">{LEVEL_HINTS[level]}</p>}
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
        Older rows are deleted automatically; 0 days keeps everything. Passwords, secrets, tokens and keys in a
        request are never stored. Crawler runs and AI-assistant (MCP) calls have their own logs.
      </p>
    </div>
  );
}
