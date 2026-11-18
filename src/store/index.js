import { create } from 'zustand';
import {
  DEFAULT_PAGE,
  getPageFromPath,
  isPageId,
  updateDocumentTitle,
  writePageUrl,
} from '../utils/pageRoutes';
import { hasPermission } from '../features/account/accountPermissions';
import {
  readCachedAccountSession,
  writeAccountOwner,
  writeCachedAccountSession,
} from '../features/account/accountSessionCache.js';

const STORAGE_KEY = 'app_theme_preference';

const getTimeBasedTheme = () => {
  if (typeof window === 'undefined') return 'dark';
  const hour = new Date().getHours();
  // Operational time (7pm to 6:59am) is dark mode. Non-operational (7am to 6:59pm) is light mode.
  if (hour >= 7 && hour < 19) {
    return 'light';
  }
  return 'dark';
};

const getInitialThemePreference = () => {
  if (typeof window === 'undefined') return 'auto';
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'auto') {
      return saved;
    }
  } catch (err) {
    // Ignore storage errors
  }
  return 'auto';
};

const resolveEffectiveTheme = (preference) => {
  if (preference === 'light') return 'light';
  if (preference === 'dark') return 'dark';
  return getTimeBasedTheme();
};

const initialPreference = getInitialThemePreference();
const initialEffective = resolveEffectiveTheme(initialPreference);
const initialAccountSession = readCachedAccountSession();

/**
 * Client-only UI state. Data returned by the server belongs in TanStack Query.
 */
export const useUiStore = create((set) => ({
  currentPage: typeof window === 'undefined' ? DEFAULT_PAGE : getPageFromPath(),
  mapFocus: null,
  themePreference: initialPreference,
  theme: initialEffective,
  toasts: [],
  accountUser: initialAccountSession?.user || null,
  accountReady: Boolean(initialAccountSession?.user),
  // True only once the server has confirmed the session on this page load.
  // The page starts from the account remembered in the browser (accountReady)
  // so it paints at once, but that session may have expired overnight: a
  // request that needs a sign-in waits for this, or it is refused with 403
  // before the sign-in screen appears (user, 13 Nov 2026).
  accountVerified: false,
  canManageUsers:
    initialAccountSession?.can_manage_users === true ||
    hasPermission(initialAccountSession?.user, 'users.manage'),

  setPage: (page, options = {}) => {
    const nextPage = isPageId(page) ? page : DEFAULT_PAGE;
    set({ currentPage: nextPage });
    writePageUrl(nextPage, options);
    updateDocumentTitle(nextPage);
  },

  setMapFocus: (focus) => {
    const latitude = Number(focus?.latitude);
    const longitude = Number(focus?.longitude);
    const hasCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude);
    const hasBlackoutGroupTarget =
      focus?.kind === 'blackout_group' && Boolean(focus?.groupId || focus?.lanternIds?.length);
    if (!hasCoordinates && !hasBlackoutGroupTarget) return;
    set({
      mapFocus: {
        ...focus,
        latitude: hasCoordinates ? latitude : undefined,
        longitude: hasCoordinates ? longitude : undefined,
        requestedAt: Date.now(),
      },
    });
  },

  clearMapFocus: () => set({ mapFocus: null }),

  setAccountSession: (session = {}) => {
    const user = session?.user || null;
    writeCachedAccountSession(user ? { ...session, user } : null);
    writeAccountOwner(user);
    set({
      accountUser: user,
      accountReady: true,
      accountVerified: Boolean(user),
      canManageUsers: session?.can_manage_users === true || hasPermission(user, 'users.manage'),
    });
  },

  setTheme: (preference) => {
    const nextPref =
      preference === 'light' || preference === 'dark' || preference === 'auto'
        ? preference
        : 'auto';
    try {
      localStorage.setItem(STORAGE_KEY, nextPref);
    } catch (err) {
      // Ignore storage errors
    }
    const nextEffective = resolveEffectiveTheme(nextPref);
    set({ themePreference: nextPref, theme: nextEffective });
  },

  toggleTheme: () => {
    set((state) => {
      const current = state.theme;
      const nextTheme = current === 'light' ? 'dark' : 'light';
      try {
        localStorage.setItem(STORAGE_KEY, nextTheme);
      } catch (err) {
        // Ignore storage errors
      }
      return { themePreference: nextTheme, theme: nextTheme };
    });
  },

  syncAutoTheme: () => {
    set((state) => {
      if (state.themePreference !== 'auto') return state;
      const nextEffective = getTimeBasedTheme();
      if (state.theme !== nextEffective) {
        return { theme: nextEffective };
      }
      return state;
    });
  },

  addToast: (message, type = 'info') => {
    const id = Date.now();
    set((state) => ({
      toasts: [...state.toasts, { id, message, type }],
    }));
    setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((toast) => toast.id !== id),
      }));
    }, 3000);
  },

  removeToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((toast) => toast.id !== id),
    }));
  },
}));

export default {
  useUiStore,
};
