import { apiGet, apiPatch, apiPost } from './client';

export const getAccountSession = ({ signal } = {}) => apiGet('/account/session', { signal });
export const signIn = (payload) => apiPost('/account/login', payload);
export const registerAccount = (payload) => apiPost('/account/register', payload);
export const signOut = () => apiPost('/account/logout', {});
export const getAccountRoles = ({ signal } = {}) => apiGet('/account/roles', { signal });
export const updateAccountProfile = (payload) => apiPatch('/account/profile', payload);
export const listAccountUsers = ({ search = '', signal } = {}) => {
  const query = new URLSearchParams();
  if (search) query.set('search', search);
  return apiGet(`/account/users${query.size ? `?${query}` : ''}`, { signal });
};
export const createAccountUser = (payload) => apiPost('/account/users', payload);
export const updateAccountUser = (id, payload) =>
  apiPatch(`/account/users/${encodeURIComponent(id)}`, payload);
