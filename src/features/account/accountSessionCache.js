/*
 * This tab's saved copy of who is signed in, so a refresh can render at once
 * instead of waiting for /api/account/session.
 */
const ACCOUNT_SESSION_CACHE_KEY = 'account_session_snapshot';
const ACCOUNT_SESSION_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/*
 * Who last signed in on this BROWSER, shared by every tab (localStorage).
 *
 * The session cookie is one per browser, so signing in as someone else in
 * another tab silently changes this tab's account too -- but this tab's own
 * cached session (sessionStorage, per tab) still names the previous one, and
 * it is what the app renders from before the server answers. A DBKL account
 * would be first-painted as the administrator that way (Seputeh 61 issues against
 * its own 26) for the few seconds until the session check. A cached session
 * whose user is not the browser's current owner is therefore not trusted, and
 * useAccountSession re-checks the moment another tab changes the owner.
 */
export const ACCOUNT_OWNER_KEY = 'account_session_owner';

export const readAccountOwner = () => {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = localStorage.getItem(ACCOUNT_OWNER_KEY);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
};

export const writeAccountOwner = (user) => {
  if (typeof window === 'undefined') return;
  try {
    const next = user ? String(user.id) : null;
    const current = readAccountOwner();
    // Only an actual change is written, so the other tabs hear only changes.
    if (current && (current.id ?? null) === next) return;
    localStorage.setItem(
      ACCOUNT_OWNER_KEY,
      JSON.stringify({
        id: next,
        name: user ? user.display_name || user.username || '' : '',
        at: Date.now(),
      }),
    );
  } catch {
    // Storage may be unavailable.
  }
};

export const readCachedAccountSession = () => {
  if (typeof window === 'undefined') return null;
  try {
    const cached = JSON.parse(sessionStorage.getItem(ACCOUNT_SESSION_CACHE_KEY) || 'null');
    const cachedAt = Number(cached?.cached_at);
    if (
      !cached?.user ||
      !Number.isFinite(cachedAt) ||
      Date.now() - cachedAt >= ACCOUNT_SESSION_CACHE_MAX_AGE_MS
    ) {
      sessionStorage.removeItem(ACCOUNT_SESSION_CACHE_KEY);
      return null;
    }
    // Another tab has since signed in as someone else (or signed out): this
    // tab's copy is stale, so wait for the server rather than render it.
    const owner = readAccountOwner();
    if (owner && (owner.id ?? null) !== String(cached.user.id)) {
      sessionStorage.removeItem(ACCOUNT_SESSION_CACHE_KEY);
      return null;
    }
    return cached;
  } catch {
    try {
      sessionStorage.removeItem(ACCOUNT_SESSION_CACHE_KEY);
    } catch {
      // Storage may be unavailable.
    }
    return null;
  }
};

export const writeCachedAccountSession = (session = {}) => {
  if (typeof window === 'undefined') return;
  try {
    if (!session?.user) {
      sessionStorage.removeItem(ACCOUNT_SESSION_CACHE_KEY);
      return;
    }
    sessionStorage.setItem(
      ACCOUNT_SESSION_CACHE_KEY,
      JSON.stringify({
        user: session.user,
        can_manage_users: session.can_manage_users === true,
        cached_at: Date.now(),
      }),
    );
  } catch {
    // Storage may be unavailable.
  }
};
