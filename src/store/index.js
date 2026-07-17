import { create } from 'zustand';
import {
  DEFAULT_PAGE,
  getPageFromPath,
  isPageId,
  updateDocumentTitle,
  writePageUrl,
} from '../utils/pageRoutes';

/**
 * Client-only UI state. Data returned by the server belongs in TanStack Query.
 */
export const useUiStore = create((set) => ({
  currentPage: typeof window === 'undefined' ? DEFAULT_PAGE : getPageFromPath(),
  theme: 'dark',
  notifications: [],
  toasts: [],

  setPage: (page, options = {}) => {
    const nextPage = isPageId(page) ? page : DEFAULT_PAGE;
    set({ currentPage: nextPage });
    writePageUrl(nextPage, options);
    updateDocumentTitle(nextPage);
  },

  setTheme: (theme) => {
    set({ theme });
  },

  toggleTheme: () => {
    set((state) => ({ theme: state.theme === 'light' ? 'dark' : 'light' }));
  },

  addNotification: (notification) => {
    set((state) => ({
      notifications: [...state.notifications, { id: Date.now(), ...notification }],
    }));
  },

  removeNotification: (id) => {
    set((state) => ({
      notifications: state.notifications.filter((notification) => notification.id !== id),
    }));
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

