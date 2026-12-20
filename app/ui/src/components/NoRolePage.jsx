// The page for somebody signed in without an Identity Atlas role.
//
// The API refuses a signed-in caller who holds no permission and owns no
// context (security review Nov 2026, F-01), except for /api/auth-me. Without
// this page the app would open and every screen would answer 403. Instead the
// user learns why, and what to ask for. AppRoot routes them here.

import { useAuth } from '@ui/auth/AuthGate';
import Button from '@ui/components/ui/Button';
import { useTheme } from '@ui/hooks/useTheme';
import Brand from './app/Brand';

export default function NoRolePage() {
  const { account, logout } = useAuth();
  const { isDark } = useTheme();
  const who = account?.username || account?.name;

  return (
    <div className={isDark ? 'dark' : ''}>
      <div className="min-h-screen bg-canvas flex items-center justify-center px-4">
        <div className="max-w-lg w-full bg-surface border border-border rounded-lg p-8 shadow-sm">
          <Brand isDark={isDark} />
          <h2 className="mt-6 text-lg font-semibold text-text">
            You don&apos;t have access to Identity Atlas yet
          </h2>
          <p className="mt-3 text-sm text-text">
            {who ? <>You&apos;re signed in as <strong>{who}</strong>, but</> : 'Your'}
            {who ? ' your' : ''} account has no role in Identity Atlas.
          </p>
          <p className="mt-3 text-sm text-text">
            Ask your Identity Atlas administrator to assign you a role, such as Admin, RoleMiner or
            Servicedesk, on the Identity Atlas application in Microsoft Entra ID. Sign out and in
            again once it is assigned.
          </p>
          <Button size="lg" onClick={logout} className="mt-6">Sign out</Button>
        </div>
      </div>
    </div>
  );
}
