import ThemeSelector from './ThemeSelector';
import { Avatar } from '@ui/components/DepartmentBadges';

// Header account button + its dropdown (user info, theme selector, per-user tab
// visibility toggles, sign out). The wrapping div carries the outside-click ref
// owned by App.
// `me` is the signed-in user resolved against crawled data (see
// auth/resolveMe.js); its photo is shown here when the account was matched.
// Undefined/null simply falls back to the initial.
export default function SettingsMenu({
  settingsRef, account, me, settingsOpen, onToggle, onClose,
  mode, setTheme, optionalTabs, visibleTabs, toggleTab, logout,
}) {
  return (
    <div className="flex items-center gap-3 relative" ref={settingsRef}>
      <button
        onClick={onToggle}
        className="flex items-center gap-2 text-sm text-text-muted hover:text-text px-3 py-1.5 rounded-lg hover:bg-surface-raised transition-colors"
        title="Settings"
      >
        <Avatar name={account?.name || account?.username} photo={me?.photo} />
        <span className="hidden sm:inline">{account?.name || account?.username || 'User'}</span>
        <svg className={`w-3.5 h-3.5 text-text-muted transition-transform ${settingsOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {settingsOpen && (
        <div className="absolute right-0 top-full mt-1 w-72 bg-surface border border-border rounded-lg shadow-lg z-50">
          {/* User info */}
          <div className="px-4 py-3 border-b border-border">
            <p className="text-sm font-medium text-text">{account?.name || 'User'}</p>
            {account?.username && <p className="text-xs text-text-muted">{account.username}</p>}
          </div>

          {/* Theme selector */}
          <div className="px-4 py-3 border-b border-border">
            <ThemeSelector mode={mode} setTheme={setTheme} />
          </div>

          {/* Tab visibility toggles */}
          <div className="px-4 py-3 border-b border-border">
            <p className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-2">Visible Tabs</p>
            {optionalTabs.map(tab => (
              <label key={tab.key} className="flex items-center justify-between py-1.5 cursor-pointer group">
                <span className="text-sm text-text">{tab.label}</span>
                {/* A switch, not a button: it announces its on/off state, and its
                    name says what it does ("Show Reports tab") rather than just
                    repeating the tab label — which would otherwise be the same
                    accessible name as the tab itself in the nav. */}
                <button
                  role="switch"
                  aria-checked={!!visibleTabs?.includes(tab.key)}
                  aria-label={`Show ${tab.label} tab`}
                  onClick={() => toggleTab(tab.key)}
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                    visibleTabs?.includes(tab.key) ? 'bg-primary' : 'bg-border'
                  }`}
                >
                  <span
                    className="inline-block h-3.5 w-3.5 rounded-full bg-surface shadow transition-transform"
                    style={{ transform: visibleTabs?.includes(tab.key) ? 'translateX(18px)' : 'translateX(2px)' }}
                  />
                </button>
              </label>
            ))}
          </div>

          {/* Sign out */}
          {account && (
            <div className="px-4 py-2">
              <button
                onClick={() => { onClose(); logout(); }}
                className="text-sm text-text-muted hover:text-text w-full text-left py-1"
              >
                Sign out
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
