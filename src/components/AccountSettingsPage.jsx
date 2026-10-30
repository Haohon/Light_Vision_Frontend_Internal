/* eslint-disable react/prop-types */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ChevronRight,
  CircleUserRound,
  Clock,
  KeyRound,
  LockKeyhole,
  Mail,
  Moon,
  Palette,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  UserCog,
  Users,
} from 'lucide-react';
import {
  createAccountUser,
  getAccountRoles,
  listAccountUsers,
  updateAccountProfile,
  updateAccountUser,
} from '../api/account';
import useAccountSession from '../features/account/hooks/useAccountSession';
import { hasPermission, roleDefinition } from '../features/account/accountPermissions';
import { useUiStore } from '../store';
import AssetLifecycleTab from '../features/settings/components/AssetLifecycleTab';

const EMPTY_USER = {
  display_name: '',
  email: '',
  department: '',
  title: '',
  role: 'viewer',
  status: 'invited',
};

const permissionLabel = (permission = '') =>
  permission
    .split('.')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

function RoleBadge({ role }) {
  const definition = roleDefinition(role);
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.08em] ${definition.tone}`}
    >
      {definition.label}
    </span>
  );
}

function StatusBadge({ status }) {
  const styles = {
    active: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    invited: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
    suspended: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
  };
  return (
    <span
      className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.08em] ${styles[status] || styles.invited}`}
    >
      {status}
    </span>
  );
}

function PageHeader({ user }) {
  return (
    <div className="flex flex-col gap-5 border-b border-slate-200 px-5 py-5 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between lg:px-7">
      <div>
        <div className="mb-1 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.18em] text-amber-600 dark:text-amber-400">
          <Settings className="h-4 w-4" />
          Account and system
        </div>
        <h1 className="text-2xl font-black tracking-tight text-slate-950 dark:text-white">
          Settings
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Manage your profile, preferences, asset conditions and authorized system users.
        </p>
      </div>
      <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/10 dark:bg-white/5">
        <div className="grid h-11 w-11 place-items-center rounded-xl bg-slate-950 text-white dark:bg-amber-400 dark:text-slate-950">
          <CircleUserRound className="h-6 w-6" />
        </div>
        <div>
          <div className="font-black text-slate-950 dark:text-white">{user.display_name}</div>
          <div className="mt-0.5 flex items-center gap-2">
            <RoleBadge role={user.role} />
            <StatusBadge status={user.status} />
          </div>
        </div>
      </div>
    </div>
  );
}

function ProfileTab({ user }) {
  const queryClient = useQueryClient();
  const addToast = useUiStore((state) => state.addToast);
  const setAccountSession = useUiStore((state) => state.setAccountSession);
  const [form, setForm] = useState({
    display_name: '',
    title: '',
    department: '',
    phone: '',
  });

  useEffect(() => {
    setForm({
      display_name: user.display_name || '',
      title: user.title || '',
      department: user.department || '',
      phone: user.phone || '',
    });
  }, [user]);

  const mutation = useMutation({
    mutationFn: updateAccountProfile,
    onSuccess: (result) => {
      setAccountSession({
        user: result.user,
        can_manage_users: hasPermission(result.user, 'users.manage'),
      });
      queryClient.setQueryData(['account', 'session'], (current) => ({
        ...current,
        user: result.user,
      }));
      addToast('Account profile updated.', 'success');
    },
    onError: (error) => addToast(error.message || 'Unable to update profile.', 'error'),
  });

  const fields = [
    ['display_name', 'Display name', 'Wan Ahmad'],
    ['title', 'Job title', 'DBKL Administrator'],
    ['department', 'Department', 'Street Lighting Operations'],
    ['phone', 'Contact number', '+60 ...'],
  ];

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(300px,0.8fr)]">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate(form);
        }}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-white/[0.035]"
      >
        <div className="mb-5">
          <h2 className="text-lg font-black text-slate-950 dark:text-white">
            Personal information
          </h2>
          <p className="text-sm text-slate-500">
            This identity is shown in the account menu and audit activity.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map(([key, label, placeholder]) => (
            <label key={key} className="block">
              <span className="mb-1.5 block text-xs font-black uppercase tracking-[0.08em] text-slate-500">
                {label}
              </span>
              <input
                value={form[key]}
                onChange={(event) =>
                  setForm((current) => ({ ...current, [key]: event.target.value }))
                }
                placeholder={placeholder}
                required={key === 'display_name'}
                className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20 dark:border-white/10 dark:bg-slate-950/50"
              />
            </label>
          ))}
        </div>
        <label className="mt-4 block">
          <span className="mb-1.5 block text-xs font-black uppercase tracking-[0.08em] text-slate-500">
            Username
          </span>
          <div className="flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-3 text-sm font-semibold text-slate-500 dark:border-white/10 dark:bg-white/5">
            <CircleUserRound className="h-4 w-4" />@{user.username}
          </div>
        </label>
        <label className="mt-4 block">
          <span className="mb-1.5 block text-xs font-black uppercase tracking-[0.08em] text-slate-500">
            Email address
          </span>
          <div className="flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-3 text-sm font-semibold text-slate-500 dark:border-white/10 dark:bg-white/5">
            <Mail className="h-4 w-4" />
            {user.email || 'No email address added'}
          </div>
        </label>
        <div className="mt-5 flex justify-end">
          <button
            type="submit"
            disabled={mutation.isPending}
            className="rounded-xl bg-slate-950 px-5 py-2.5 text-sm font-black text-white shadow-lg transition hover:-translate-y-0.5 disabled:opacity-50 dark:bg-amber-400 dark:text-slate-950"
          >
            {mutation.isPending ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>

      <div className="space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-white/[0.035]">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="font-black text-slate-950 dark:text-white">Account protected</div>
              <div className="text-xs text-slate-500">Active administrative session</div>
            </div>
          </div>
          <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-sm dark:border-white/10">
            <div className="flex justify-between gap-3">
              <span className="text-slate-500">Role</span>
              <RoleBadge role={user.role} />
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500">Last active</span>
              <span className="font-bold">
                {user.last_active_at
                  ? new Date(user.last_active_at).toLocaleString('en-MY')
                  : 'Current session'}
              </span>
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm dark:border-amber-400/20 dark:bg-amber-400/5">
          <div className="flex gap-3">
            <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <div className="font-black text-slate-950 dark:text-white">Authentication</div>
              <p className="mt-1 leading-6 text-slate-600 dark:text-slate-300">
                Your username and password protect this account. Access to each module is controlled
                by the role shown above.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function AccessTab({ rolesData, user }) {
  const roles = rolesData?.roles || [];
  const groups = rolesData?.permission_groups || [];
  const effective = new Set(user.effective_permissions || []);
  const allAccess = effective.has('*');

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {roles.map((role) => {
          const active = role.id === user.role;
          return (
            <div
              key={role.id}
              className={`rounded-2xl border p-5 transition ${active ? 'border-amber-400 bg-amber-50 shadow-sm dark:bg-amber-400/5' : 'border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.035]'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <RoleBadge role={role.id} />
                {active && <Check className="h-5 w-5 text-emerald-500" />}
              </div>
              <p className="mt-3 text-sm leading-6 text-slate-500 dark:text-slate-400">
                {role.description}
              </p>
              <div className="mt-3 text-xs font-black text-slate-700 dark:text-slate-200">
                {role.permissions.includes('*')
                  ? 'All permissions'
                  : `${role.permissions.length} permissions`}
              </div>
              {role.session_policy === 'continuous' && (
                <div className="mt-2 text-xs font-bold text-emerald-600 dark:text-emerald-300">
                  Continuous display session
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.035]">
        <div className="border-b border-slate-200 px-5 py-4 dark:border-white/10">
          <h2 className="font-black text-slate-950 dark:text-white">Your effective access</h2>
          <p className="text-sm text-slate-500">
            Permissions are inherited from your assigned role.
          </p>
        </div>
        <div className="grid gap-px bg-slate-200 dark:bg-white/10 sm:grid-cols-2 xl:grid-cols-3">
          {groups.map((group) => (
            <div key={group.module} className="bg-white p-4 dark:bg-[#0b1320]">
              <div className="mb-3 flex items-center gap-2 font-black">
                <LockKeyhole className="h-4 w-4 text-amber-500" />
                {group.module}
              </div>
              <div className="space-y-2">
                {group.permissions.map((permission) => {
                  const allowed = allAccess || effective.has(permission);
                  return (
                    <div key={permission} className="flex items-center gap-2 text-xs">
                      <span
                        className={`grid h-5 w-5 place-items-center rounded-full ${allowed ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15' : 'bg-slate-100 text-slate-300 dark:bg-white/5'}`}
                      >
                        {allowed && <Check className="h-3 w-3" />}
                      </span>
                      <span
                        className={
                          allowed
                            ? 'font-bold text-slate-700 dark:text-slate-200'
                            : 'text-slate-400'
                        }
                      >
                        {permissionLabel(permission)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function UserManagementTab({ roles }) {
  const queryClient = useQueryClient();
  const addToast = useUiStore((state) => state.addToast);
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [newUser, setNewUser] = useState(EMPTY_USER);
  const usersQuery = useQuery({
    queryKey: ['account', 'users', search],
    queryFn: ({ signal }) => listAccountUsers({ search, signal }),
    staleTime: 15_000,
  });

  const refreshUsers = () => queryClient.invalidateQueries({ queryKey: ['account', 'users'] });
  const createMutation = useMutation({
    mutationFn: createAccountUser,
    onSuccess: () => {
      setNewUser(EMPTY_USER);
      setShowCreate(false);
      refreshUsers();
      addToast('User account created.', 'success');
    },
    onError: (error) => addToast(error.message || 'Unable to create user.', 'error'),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, changes }) => updateAccountUser(id, changes),
    onSuccess: () => {
      refreshUsers();
      addToast('User access updated.', 'success');
    },
    onError: (error) => {
      refreshUsers();
      addToast(error.body?.error || error.message || 'Unable to update user.', 'error');
    },
  });

  const users = usersQuery.data?.users || [];
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-black text-slate-950 dark:text-white">User management</h2>
          <p className="text-sm text-slate-500">
            Assign a role and account status to each authorized user.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((value) => !value)}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-black text-slate-950 shadow-sm"
        >
          <Plus className="h-4 w-4" />
          Add user
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            createMutation.mutate(newUser);
          }}
          className="grid gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-400/20 dark:bg-amber-400/5 md:grid-cols-2 xl:grid-cols-6"
        >
          <input
            required
            placeholder="Full name"
            value={newUser.display_name}
            onChange={(event) =>
              setNewUser((current) => ({ ...current, display_name: event.target.value }))
            }
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-amber-400 dark:border-white/10 dark:bg-slate-950 xl:col-span-1"
          />
          <input
            required
            type="email"
            placeholder="Email"
            value={newUser.email}
            onChange={(event) =>
              setNewUser((current) => ({ ...current, email: event.target.value }))
            }
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-amber-400 dark:border-white/10 dark:bg-slate-950 xl:col-span-2"
          />
          <input
            placeholder="Department"
            value={newUser.department}
            onChange={(event) =>
              setNewUser((current) => ({ ...current, department: event.target.value }))
            }
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-amber-400 dark:border-white/10 dark:bg-slate-950"
          />
          <select
            value={newUser.role}
            onChange={(event) =>
              setNewUser((current) => ({ ...current, role: event.target.value }))
            }
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold dark:border-white/10 dark:bg-slate-950"
          >
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.label}
              </option>
            ))}
          </select>
          <button
            disabled={createMutation.isPending}
            className="h-10 rounded-xl bg-slate-950 px-4 text-sm font-black text-white dark:bg-amber-400 dark:text-slate-950"
          >
            {createMutation.isPending ? 'Creating…' : 'Create account'}
          </button>
        </form>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.035]">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm font-bold text-slate-500">
            {usersQuery.data?.total || 0} authorized users
          </div>
          <label className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-white/10 dark:bg-slate-950/50">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search users…"
              className="w-52 bg-transparent text-sm outline-none"
            />
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[850px] border-collapse text-left">
            <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-[0.1em] text-slate-500 dark:bg-white/5">
              <tr>
                <th className="px-5 py-3">User</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Role level</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-5 py-3 text-right">Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/10">
              {users.map((user) => (
                <tr
                  key={user.id}
                  className="transition hover:bg-slate-50 dark:hover:bg-white/[0.025]"
                >
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100 font-black text-slate-600 dark:bg-white/10 dark:text-slate-200">
                        {(user.display_name || '?').slice(0, 1).toUpperCase()}
                      </div>
                      <div>
                        <div className="font-black text-slate-950 dark:text-white">
                          {user.display_name}
                        </div>
                        <div className="text-xs text-slate-500">
                          @{user.username || 'sign-in not configured'}
                          {user.email ? ` · ${user.email}` : ''}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-4 text-sm font-semibold text-slate-600 dark:text-slate-300">
                    {user.department || '—'}
                  </td>
                  <td className="px-4 py-4">
                    <select
                      value={user.role}
                      disabled={updateMutation.isPending}
                      onChange={(event) =>
                        updateMutation.mutate({
                          id: user.id,
                          changes: { role: event.target.value },
                        })
                      }
                      className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-black dark:border-white/10 dark:bg-slate-950"
                    >
                      {roles.map((role) => (
                        <option key={role.id} value={role.id}>
                          {role.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-4">
                    <select
                      value={user.status}
                      disabled={updateMutation.isPending}
                      onChange={(event) =>
                        updateMutation.mutate({
                          id: user.id,
                          changes: { status: event.target.value },
                        })
                      }
                      className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-black dark:border-white/10 dark:bg-slate-950"
                    >
                      <option value="active">Active</option>
                      <option value="invited">Invited</option>
                      <option value="suspended">Suspended</option>
                    </select>
                  </td>
                  <td className="px-5 py-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <RoleBadge role={user.role} />
                      <ChevronRight className="h-4 w-4 text-slate-300" />
                    </div>
                  </td>
                </tr>
              ))}
              {!users.length && !usersQuery.isLoading && (
                <tr>
                  <td
                    colSpan="5"
                    className="px-5 py-12 text-center text-sm font-bold text-slate-400"
                  >
                    No users match this search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default function AccountSettingsPage() {
  const sessionQuery = useAccountSession();
  const accountUser = useUiStore((state) => state.accountUser);
  const canManageUsers = useUiStore((state) => state.canManageUsers);
  const canSeeLifecycle = hasPermission(accountUser, 'map.view');
  const canEditLifecycle = hasPermission(accountUser, 'assets.manage');
  const themePreference = useUiStore((state) => state.themePreference || state.theme);
  const effectiveTheme = useUiStore((state) => state.theme);
  const setTheme = useUiStore((state) => state.setTheme);
  const [activeTab, setActiveTab] = useState('profile');
  const rolesQuery = useQuery({
    queryKey: ['account', 'roles'],
    queryFn: ({ signal }) => getAccountRoles({ signal }),
    staleTime: 5 * 60_000,
  });

  const tabs = useMemo(
    () => [
      { id: 'profile', label: 'My profile', icon: CircleUserRound },
      { id: 'access', label: 'Access & role', icon: ShieldCheck },
      { id: 'appearance', label: 'Preferences', icon: Palette },
      // The map's asset lifecycle periods: read by anyone who sees the map,
      // changed with assets.manage.
      ...(canSeeLifecycle ? [{ id: 'lifecycle', label: 'Asset conditions', icon: Sparkles }] : []),
      ...(canManageUsers ? [{ id: 'users', label: 'User management', icon: Users }] : []),
    ],
    [canManageUsers, canSeeLifecycle],
  );

  useEffect(() => {
    if (!tabs.some((tab) => tab.id === activeTab)) setActiveTab('profile');
  }, [activeTab, tabs]);

  if (sessionQuery.isLoading && !accountUser) {
    return (
      <div className="grid h-full place-items-center text-sm font-bold text-slate-500">
        Loading account…
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-slate-50 dark:bg-[#080f1b]">
      <PageHeader user={accountUser} />
      <div className="grid min-h-0 flex-1 lg:grid-cols-[230px_minmax(0,1fr)]">
        <aside className="border-b border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0b1320] lg:border-b-0 lg:border-r lg:p-4">
          <nav className="flex gap-2 overflow-x-auto lg:block lg:space-y-1">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-black transition lg:w-full ${active ? 'bg-slate-950 text-white shadow-md dark:bg-amber-400 dark:text-slate-950' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-950 dark:hover:bg-white/5 dark:hover:text-white'}`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
          <div className="mt-6 hidden rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-500 dark:border-white/10 dark:bg-white/5 lg:block">
            <div className="mb-1 flex items-center gap-2 font-black text-slate-800 dark:text-white">
              <UserCog className="h-4 w-4 text-amber-500" />
              Role-controlled
            </div>
            Navigation and account administration follow the permissions assigned here.
          </div>
        </aside>

        <main className="min-h-0 overflow-y-auto p-4 sm:p-5 lg:p-7">
          {activeTab === 'profile' && <ProfileTab user={accountUser} />}
          {activeTab === 'access' && <AccessTab rolesData={rolesQuery.data} user={accountUser} />}
          {activeTab === 'appearance' && (
            <div className="max-w-3xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-white/[0.035]">
              <h2 className="text-lg font-black text-slate-950 dark:text-white">
                Appearance preference
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Choose how this account displays the monitoring system.
              </p>
              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                {[
                  [
                    'auto',
                    'Auto mode',
                    'Time-based theme (7 AM – 7 PM light, 7 PM – 7 AM dark)',
                    Clock,
                  ],
                  ['light', 'Light mode', 'High-contrast daytime workspace', Sun],
                  ['dark', 'Dark mode', 'Reduced-glare operations workspace', Moon],
                ].map(([value, label, description, Icon]) => {
                  const selected = themePreference === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setTheme(value)}
                      className={`relative flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                        selected
                          ? 'border-amber-400 bg-amber-50/70 ring-2 ring-amber-400/20 dark:bg-amber-400/10'
                          : 'border-slate-200 hover:border-slate-300 dark:border-white/10 dark:hover:border-white/20'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`grid h-8 w-8 place-items-center rounded-xl ${selected ? 'bg-amber-400 text-slate-950' : 'bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300'}`}
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                            <span className="font-black text-slate-950 dark:text-white">
                              {label}
                            </span>
                          </div>
                          {selected && <Check className="h-5 w-5 text-emerald-500" />}
                        </div>
                        <div className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">
                          {description}
                        </div>
                      </div>
                      {value === 'auto' && selected && (
                        <div className="mt-3 text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                          Active theme: {effectiveTheme === 'dark' ? 'Dark mode' : 'Light mode'}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {activeTab === 'lifecycle' && canSeeLifecycle && (
            <AssetLifecycleTab canEdit={canEditLifecycle} />
          )}
          {activeTab === 'users' && canManageUsers && (
            <UserManagementTab roles={rolesQuery.data?.roles || []} />
          )}
        </main>
      </div>
    </div>
  );
}
