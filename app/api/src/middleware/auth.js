// JWT validation middleware. Reads its configuration from authConfig.js (which
// is hot-reloadable from the Admin → Authentication page) instead of static
// process.env values, so flipping auth on/off doesn't require a container restart.
//
// When auth is disabled the middleware is a no-op (next() immediately).

import jwt from 'jsonwebtoken';
import {
  isAuthEnabled,
  getJwksClient,
  getTenantId,
  getClientId,
  getRequiredRoles,
  getRolePermissions,
} from '../config/authConfig.js';
import { isReadTokenFormat, findActiveByPlaintext } from '../auth/readTokens.js';
import { resolvePermissions } from '../auth/permissions.js';
import { applyContextOwnerMode } from './contextOwnerMode.js';

// The request path the prefix guards below compare against: originalUrl (not
// req.path, which is mount-stripped under app.use('/api', ...)), without the
// query string, lower-cased. Express matches routes case-insensitively by
// default, so a case-sensitive prefix compare could be sidestepped by changing
// the casing of a path segment while the router still dispatched to the same
// handler (SEC-2026-09 M-01). Normalising here keeps the guards aligned with
// how Express actually routes.
export function guardPath(req) {
  return String(req.originalUrl || '').split('?')[0].toLowerCase();
}

// jwks-rsa's getSigningKey is callback-shaped. We need a stable function ref
// that resolves the *current* client at call time so a hot reload picks up the
// new tenant on the next request.
function makeKeyResolver() {
  return function getKey(header, callback) {
    const client = getJwksClient();
    if (!client) return callback(new Error('Auth is enabled but JWKS client is not initialized'));
    client.getSigningKey(header.kid, (err, key) => {
      if (err) return callback(err);
      callback(null, key.getPublicKey());
    });
  };
}

const keyResolver = makeKeyResolver();

export function authMiddleware(req, res, next) {
  if (!isAuthEnabled()) return next();

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid authorization header' });
  }

  const token = authHeader.split(' ')[1];

  // Crawler API keys (fgc_) are valid only on routes protected by
  // crawlerAuthMiddleware further down the Express chain — those mounts use
  // the prefixes /api/crawlers and /api/ingest (see index.js). For requests
  // on those prefixes, call next() so the request reaches crawlerAuthMiddleware
  // which performs the real key validation. For any other /api/* path
  // (admin, UI, etc.) reject — a bare fgc_-prefixed string must not pass
  // here unchecked, or it'd bypass admin auth entirely.
  if (token.startsWith('fgc_')) {
    // Use originalUrl because req.path inside an app.use('/api', ...) layer
    // reflects the mount-stripped path on some Express versions.
    const fullPath = guardPath(req);
    if (fullPath.startsWith('/api/crawlers/') || fullPath.startsWith('/api/ingest/')) {
      return next();
    }
    return res.status(401).json({ error: 'Crawler API keys are not valid for this endpoint' });
  }

  // Read-only API keys (`fgr_…`) are accepted on GET requests to non-admin
  // endpoints — that's all downstream tooling (Excel Power Query, BI imports)
  // needs and it keeps the blast radius of a leaked read token contained.
  // Anything mutating or admin-scoped MUST come from a real signed-in user.
  if (isReadTokenFormat(token)) {
    if (req.method !== 'GET') {
      return res.status(403).json({ error: 'Read API keys may only be used for GET requests' });
    }
    // Use originalUrl, not req.path: under app.use('/api', ...) the mount prefix
    // is stripped from req.path, so a `/api/admin/` check on req.path would never
    // match — leaving admin GET endpoints reachable with a leaked read token
    // (security finding H-08). originalUrl preserves the full path (same fix the
    // fgc_ block above uses), lower-cased by guardPath() so path casing
    // cannot sidestep the compare (SEC-2026-09 M-01).
    if (guardPath(req).startsWith('/api/admin/')) {
      return res.status(403).json({ error: 'Read API keys cannot access admin endpoints' });
    }
    findActiveByPlaintext(token).then(row => {
      if (!row) return res.status(401).json({ error: 'Invalid, revoked, or expired read API key' });
      req.readToken = { id: row.id, name: row.name };
      next();
    }).catch(err => {
      console.error('Read token lookup failed:', err.message);
      res.status(500).json({ error: 'Authentication service error' });
    });
    return;
  }

  // Accept ONLY access tokens issued for our exposed API scope
  // (aud = api://<clientId>). The bare <clientId> audience is deliberately
  // NOT accepted: an id_token's aud is the bare client ID, and id_tokens are
  // minted on every interactive sign-in, cached in browsers/logs, and are not
  // meant for API authorization (security finding H-01). The SPA already
  // requests the `api://<clientId>/access` scope, so its access tokens carry
  // aud = api://<clientId>. (Requires the Entra App ID URI to be the default
  // `api://<clientId>` — see the setup walkthrough's "Expose an API" step.)
  verifyEntraAccessToken(token, `api://${getClientId()}`).then((decoded) => {
    const access = resolveAccess(decoded);
    req.user = decoded;
    req.user.roles = access.roles;
    // A caller the AUTH_REQUIRED_ROLES gate refuses holds no permission here,
    // whatever their roles map to — so /api/auth-me tells the app the same.
    req.user.permissions = access.missesRequiredRole ? new Set() : access.permissions;
    if (req.user.permissions.size > 0) return next();

    // Deny by default (security review Nov 2026, F-01). A caller with no
    // permission — roles that map to nothing, no role at all, or missing a
    // required role — gets nothing, unless they are a context owner
    // (Accountable / Responsible for a context, with the Admin → Authentication
    // switch on). contextOwnerMode.js decides; when they are not one, `otherwise`
    // refuses. Before, a roleless caller was let through to every read route, so
    // an Entra app that did not require assignment opened all data to the whole
    // tenant. The one exception is /api/auth-me: it only describes the caller
    // and lets the app explain why there is nothing to show.
    const path = guardPath(req);
    let otherwise;
    if (path === AUTH_ME_PATH) otherwise = next;
    else if (access.missesRequiredRole) otherwise = refuseMissingRole(res, access.roles);
    else otherwise = refuseNoRole(res);
    return applyContextOwnerMode(req, res, next, { path, otherwise });
  }, (err) => {
    if (err.code === 'TENANT_MISMATCH') {
      console.error(err.message);
      return res.status(401).json({ error: 'Token issued by unexpected tenant' });
    }
    console.error('Token validation failed:', err.message);
    res.status(401).json({ error: 'Invalid or expired token' });
  });
}

// The path that answers every signed-in caller, with or without a role.
export const AUTH_ME_PATH = '/api/auth-me';

// The 403 body for a signed-in caller who holds no permission and owns no
// context. The UI recognises `code` and shows the "no role" screen.
export const NO_ROLE_ERROR = 'Your account has no role in Identity Atlas';
export const NO_ROLE_CODE = 'NO_ROLE';

function refuseNoRole(res) {
  return () => res.status(403).json({ error: NO_ROLE_ERROR, code: NO_ROLE_CODE });
}

function refuseMissingRole(res, tokenRoles) {
  return () => {
    logMissingRole(tokenRoles);
    res.status(403).json({ error: 'Insufficient permissions' });
  };
}

function logMissingRole(tokenRoles) {
  console.error(`Token missing required role. Has: [${tokenRoles.join(', ')}], needs one of: [${getRequiredRoles().join(', ')}]`);
}

// Verify an Entra-issued access token: signature (tenant JWKS), RS256, issuer
// (v1 or v2 endpoint of the configured tenant), the given audience(s), and —
// defense-in-depth — the `tid` claim. Resolves to the decoded claims; rejects
// with err.code === 'TENANT_MISMATCH' for a token from another tenant. Shared by
// the API's authMiddleware and the MCP endpoint (mcp/auth.js), so both check a
// token the same way and only differ in which audience they accept.
export function verifyEntraAccessToken(token, audience) {
  const tenantId = getTenantId();
  return new Promise((resolve, reject) => {
    jwt.verify(token, keyResolver, {
      audience,
      issuer: [
        `https://login.microsoftonline.com/${tenantId}/v2.0`,
        `https://sts.windows.net/${tenantId}/`,
      ],
      algorithms: ['RS256'],
    }, (err, decoded) => {
      if (err) return reject(err);
      if (decoded.tid && decoded.tid !== tenantId) {
        const mismatch = new Error(`Token tenant mismatch: expected ${tenantId}, got ${decoded.tid}`);
        mismatch.code = 'TENANT_MISMATCH';
        return reject(mismatch);
      }
      resolve(decoded);
    });
  });
}

// A verified token's app roles, the permissions they map to, and whether the
// optional AUTH_REQUIRED_ROLES gate refuses the caller.
//
// Fail closed: a token whose roles aren't in the mapping resolves to an
// EMPTY permission set and is denied by every requirePermission gate. There
// is deliberately NO "no recognised roles -> wildcard admin" fallback — that
// previously made any authenticated tenant user a full admin whenever app
// roles hadn't been assigned yet (security finding C-01).
//
// To grant access, assign the user an Entra app role that the mapping maps
// to permissions (the seed maps the 'Admin' role to '*'). Locked yourself
// out by enabling auth before assigning a role? Use the CLI to toggle auth
// off, assign the role, then turn it back on (see cli/auth-config.js).
// A roleless caller is refused everywhere except /api/auth-me (F-01, see
// authMiddleware); only a context owner gets in without a role.
export function resolveAccess(decoded) {
  const tokenRoles = Array.isArray(decoded.roles) ? decoded.roles : [];
  // Optional app-role gate — coarse "must have one of these roles" check
  // configured via AUTH_REQUIRED_ROLES. Independent of the permission
  // model; if both are set, both must pass.
  const requiredRoles = getRequiredRoles();
  const missesRequiredRole = !!requiredRoles && requiredRoles.length > 0
    && !requiredRoles.some(r => tokenRoles.includes(r));
  return { roles: tokenRoles, permissions: resolvePermissions(tokenRoles, getRolePermissions()), missesRequiredRole };
}

// The same, or null when the AUTH_REQUIRED_ROLES gate refuses the caller — for
// a caller with no context-owner fallback (the MCP endpoint).
export function accessFromClaims(decoded) {
  const { roles, permissions, missesRequiredRole } = resolveAccess(decoded);
  if (missesRequiredRole) {
    logMissingRole(roles);
    return null;
  }
  return { roles, permissions };
}

// Does this request's caller hold ANY of `required`? The decision behind
// requirePermission(), for a handler that only changes what it returns (the
// Dashboard adds a failed run's error text for those who may open its
// settings). Open when auth is off; an fgr_ read token holds data.read only —
// the upstream middleware already restricts it to GET + non-admin endpoints.
export function holdsPermission(req, ...required) {
  if (!isAuthEnabled()) return true;
  if (req.readToken) return required.includes('data.read');
  const perms = req.user?.permissions;
  if (!perms) return false;
  return perms.has('*') || required.some(p => perms.has(p));
}

// Per-route permission gate. Use at the mount line (most routers) or as a
// per-handler middleware (mixed routers with read GETs + admin POSTs).
//
//   app.use('/api', authMiddleware, requirePermission('admin.crawlers'), adminCrawlersRouter);
//   router.post('/categories', requirePermission('data.write.categories'), handler);
//
// Accepts one or more permission strings — having ANY one of them is enough.
// When auth is disabled the gate is a no-op (open mode bypass).
export function requirePermission(...required) {
  if (required.length === 0) {
    throw new Error('requirePermission() requires at least one permission name');
  }
  return function permissionGate(req, res, next) {
    if (holdsPermission(req, ...required)) return next();

    if (req.readToken) {
      return res.status(403).json({ error: 'Read API keys cannot access this endpoint', required });
    }
    const perms = req.user?.permissions;
    if (!perms) {
      // Should not happen — authMiddleware always sets this on a valid JWT.
      // Treat as misconfiguration, deny rather than crash.
      return res.status(403).json({ error: 'No permissions resolved for user', required });
    }

    return res.status(403).json({
      error: 'Insufficient permissions',
      required,
      have: Array.from(perms).filter(p => p !== '*'),
    });
  };
}

// Refuse fgr_ read tokens outright on a route that is not data — e.g. the
// Performance page's request log (SEC-2026-09 L-02). A no-op for signed-in
// users and in open mode; pair it with a requirePermission gate.
export function rejectReadTokens(req, res, next) {
  if (req.readToken) {
    return res.status(403).json({ error: 'Read API keys cannot access this endpoint' });
  }
  next();
}
