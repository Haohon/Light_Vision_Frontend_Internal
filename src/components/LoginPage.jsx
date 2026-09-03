/* eslint-disable react/prop-types */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lightbulb,
  LockKeyhole,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { registerAccount, signIn } from '../api/account';
import { useUiStore } from '../store';

const errorMessage = (error, fallback) => error?.body?.error || error?.message || fallback;

function TextField({ icon: Icon, label, ...props }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-black uppercase tracking-[0.12em] text-slate-500">
        {label}
      </span>
      <div className="flex h-12 items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 transition focus-within:border-amber-400 focus-within:ring-2 focus-within:ring-amber-400/20 dark:border-white/10 dark:bg-slate-950/60">
        <Icon className="h-[18px] w-[18px] shrink-0 text-slate-400" />
        <input
          {...props}
          className="min-w-0 flex-1 bg-transparent text-sm font-bold text-slate-950 outline-none placeholder:font-medium placeholder:text-slate-400 dark:text-white"
        />
      </div>
    </label>
  );
}

export default function LoginPage() {
  const queryClient = useQueryClient();
  const setAccountSession = useUiStore((state) => state.setAccountSession);
  const setPage = useUiStore((state) => state.setPage);
  const theme = useUiStore((state) => state.theme);
  const [mode, setMode] = useState('login');
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState({ username: '', password: '', confirmPassword: '' });
  const [formError, setFormError] = useState('');

  const mutation = useMutation({
    mutationFn: (payload) => mode === 'login' ? signIn(payload) : registerAccount(payload),
    onSuccess: (session) => {
      setFormError('');
      queryClient.setQueryData(['account', 'session'], session);
      setAccountSession(session);
      setPage('map', { replace: true });
    },
    onError: (error) => {
      setFormError(errorMessage(error, mode === 'login' ? 'Unable to sign in.' : 'Unable to register.'));
    },
  });

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setFormError('');
    mutation.reset();
  };

  const submit = (event) => {
    event.preventDefault();
    setFormError('');
    const username = form.username.trim();
    if (mode === 'register' && form.password !== form.confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }
    mutation.mutate({ username, password: form.password });
  };

  return (
    <div className={`${theme === 'dark' ? 'dark theme-dark' : 'theme-light'} min-h-screen bg-slate-100 text-slate-950 dark:bg-[#050a12] dark:text-white`}>
      <div className="relative grid min-h-screen overflow-hidden lg:grid-cols-[minmax(360px,0.9fr)_minmax(520px,1.1fr)]">
        <div className="relative hidden overflow-hidden bg-[#071321] p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
          <div className="absolute inset-0 opacity-40 [background-image:radial-gradient(circle_at_20%_20%,rgba(251,191,36,.28),transparent_32%),radial-gradient(circle_at_80%_80%,rgba(14,165,233,.18),transparent_35%)]" />
          <div className="absolute inset-0 opacity-[0.08] [background-image:linear-gradient(rgba(255,255,255,.7)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.7)_1px,transparent_1px)] [background-size:40px_40px]" />

          <div className="relative flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/20">
              <Lightbulb className="h-6 w-6" fill="currentColor" />
            </div>
            <div>
              <div className="text-xl font-black tracking-tight"><span className="text-amber-400">KL</span> Light Vision</div>
              <div className="text-xs font-bold uppercase tracking-[0.18em] text-slate-400">Street lighting operations</div>
            </div>
          </div>

          <div className="relative max-w-xl">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-amber-400/20 bg-amber-400/10 px-3 py-1.5 text-xs font-black uppercase tracking-[0.12em] text-amber-300">
              <ShieldCheck className="h-4 w-4" />
              Authorized access
            </div>
            <h1 className="text-4xl font-black leading-tight tracking-tight xl:text-5xl">
              One secure workspace for the city&apos;s lighting network.
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-slate-300">
              Monitor lantern health, coordinate maintenance, and respond to incidents across Kuala Lumpur.
            </p>
          </div>

          <div className="relative text-xs font-semibold text-slate-500">
            Dewan Bandaraya Kuala Lumpur · Operational monitoring system
          </div>
        </div>

        <main className="flex min-h-screen items-center justify-center p-5 sm:p-8">
          <div className="w-full max-w-md">
            <div className="mb-8 flex items-center gap-3 lg:hidden">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-amber-400 text-slate-950">
                <Lightbulb className="h-5 w-5" fill="currentColor" />
              </div>
              <div className="text-lg font-black"><span className="text-amber-500">KL</span> Light Vision</div>
            </div>

            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-900/5 dark:border-white/10 dark:bg-[#0b1422] dark:shadow-black/20 sm:p-8">
              <div>
                <div className="text-[11px] font-black uppercase tracking-[0.16em] text-amber-600 dark:text-amber-400">
                  {mode === 'login' ? 'Welcome back' : 'Create an account'}
                </div>
                <h2 className="mt-1 text-2xl font-black tracking-tight">
                  {mode === 'login' ? 'Sign in to continue' : 'Register for access'}
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
                  {mode === 'login'
                    ? 'Enter your username and password.'
                    : 'Choose a unique username and a secure password.'}
                </p>
              </div>

              <form onSubmit={submit} className="mt-6 space-y-4">
                <TextField
                  icon={UserRound}
                  label="Username"
                  name="username"
                  value={form.username}
                  onChange={(event) => setForm((current) => ({ ...current, username: event.target.value }))}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck="false"
                  minLength="3"
                  maxLength="32"
                  pattern="[A-Za-z0-9._\-]+"
                  placeholder="Your username"
                  required
                />

                <label className="block">
                  <span className="mb-1.5 block text-[11px] font-black uppercase tracking-[0.12em] text-slate-500">Password</span>
                  <div className="flex h-12 items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 transition focus-within:border-amber-400 focus-within:ring-2 focus-within:ring-amber-400/20 dark:border-white/10 dark:bg-slate-950/60">
                    <LockKeyhole className="h-[18px] w-[18px] shrink-0 text-slate-400" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      value={form.password}
                      onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      minLength="8"
                      maxLength="128"
                      placeholder="At least 8 characters"
                      required
                      className="min-w-0 flex-1 bg-transparent text-sm font-bold text-slate-950 outline-none placeholder:font-medium placeholder:text-slate-400 dark:text-white"
                    />
                    <button type="button" onClick={() => setShowPassword((visible) => !visible)} className="text-slate-400 transition hover:text-slate-700 dark:hover:text-white" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                      {showPassword ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
                    </button>
                  </div>
                </label>

                {mode === 'register' && (
                  <TextField
                    icon={LockKeyhole}
                    label="Confirm password"
                    type="password"
                    name="confirmPassword"
                    value={form.confirmPassword}
                    onChange={(event) => setForm((current) => ({ ...current, confirmPassword: event.target.value }))}
                    autoComplete="new-password"
                    minLength="8"
                    maxLength="128"
                    placeholder="Repeat your password"
                    required
                  />
                )}

                {formError && (
                  <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-bold text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
                    {formError}
                  </div>
                )}

                <button type="submit" disabled={mutation.isPending} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-950 text-sm font-black text-white shadow-lg transition hover:-translate-y-0.5 disabled:cursor-wait disabled:opacity-60 dark:bg-amber-400 dark:text-slate-950">
                  {mutation.isPending
                    ? (mode === 'login' ? 'Signing in…' : 'Creating account…')
                    : (mode === 'login' ? 'Sign in' : 'Create account')}
                  {!mutation.isPending && <ArrowRight className="h-4 w-4" />}
                </button>
              </form>

              <div className="mt-6 border-t border-slate-100 pt-5 text-center text-sm text-slate-500 dark:border-white/10">
                {mode === 'login' ? 'Need an account?' : 'Already registered?'}
                <button type="button" onClick={() => switchMode(mode === 'login' ? 'register' : 'login')} className="ml-1.5 font-black text-amber-600 hover:text-amber-700 dark:text-amber-400">
                  {mode === 'login' ? 'Register' : 'Sign in'}
                </button>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
