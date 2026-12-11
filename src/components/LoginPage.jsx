/* eslint-disable react/prop-types */
import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Eye, EyeOff, LockKeyhole, ShieldCheck, UserRound } from 'lucide-react';
import { registerAccount, signIn } from '../api/account';
import { useUiStore } from '../store';
import BrandLogo from './common/BrandLogo';
import LoginStreetScene from './LoginStreetScene';

/*
 * 9 Dec 2026: the login page follows mockup B ("i want thi design, but ...
 * use back our current login word"): a night street of lamp posts on the
 * left, a light sign-in form on the right, and every word as before.
 *
 * The page has one fixed look, so its colours and sizes are written out
 * (hex and px; the app's root font is 14px, so rem sizes would come out
 * smaller than the mockup). It is not wrapped in the app's theme-light /
 * theme-dark classes: theme-light repaints any text-white, text-slate-300..500
 * and bg-slate-9xx class (see src/index.css), which is what made the old
 * heading hard to read.
 *
 * The rest of the app is regular weight (src/index.css), but the mockup's
 * headings are bold: .login-page lets this page's font-* classes through,
 * and Inter's bold weights are loaded only while the page is open, so the
 * app's own text is unchanged after signing in.
 */
const LOGIN_FONT_URL =
  'https://fonts.googleapis.com/css2?family=Inter:wght@600;700;800&display=swap';

const errorMessage = (error, fallback) => error?.body?.error || error?.message || fallback;

const FIELD_BOX =
  'group flex h-[48px] items-center gap-[10px] rounded-[12px] border border-[#cbd5e1] bg-[#ffffff] px-[14px] transition focus-within:border-[#f59e0b] focus-within:shadow-[0_0_0_4px_rgba(245,158,11,0.15)]';
const FIELD_ICON =
  'h-[18px] w-[18px] shrink-0 text-[#94a3b8] transition group-focus-within:text-[#fbbf24]';
const FIELD_INPUT =
  'min-w-0 flex-1 bg-transparent text-[14px] font-semibold text-[#0f172a] caret-[#f59e0b] outline-none placeholder:font-normal placeholder:text-[#94a3b8]';
const FIELD_LABEL = 'mb-[8px] block text-[12px] font-semibold text-[#475569]';

function TextField({ icon: Icon, label, ...props }) {
  return (
    <label className="block">
      <span className={FIELD_LABEL}>{label}</span>
      <div className={FIELD_BOX}>
        <Icon className={FIELD_ICON} />
        <input {...props} className={FIELD_INPUT} />
      </div>
    </label>
  );
}

function useLoginFont() {
  useEffect(() => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = LOGIN_FONT_URL;
    document.head.appendChild(link);
    return () => link.remove();
  }, []);
}

export default function LoginPage() {
  const queryClient = useQueryClient();
  const setAccountSession = useUiStore((state) => state.setAccountSession);
  const setPage = useUiStore((state) => state.setPage);
  const [mode, setMode] = useState('login');
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState({ username: '', password: '', confirmPassword: '' });
  const [formError, setFormError] = useState('');
  useLoginFont();

  const mutation = useMutation({
    mutationFn: (payload) => (mode === 'login' ? signIn(payload) : registerAccount(payload)),
    onSuccess: (session) => {
      setFormError('');
      queryClient.setQueryData(['account', 'session'], session);
      setAccountSession(session);
      setPage('map', { replace: true });
    },
    onError: (error) => {
      setFormError(
        errorMessage(error, mode === 'login' ? 'Unable to sign in.' : 'Unable to register.'),
      );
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
    <div className="login-page min-h-screen bg-[#f8fafc] text-[#0f172a] lg:flex">
      <aside className="relative hidden overflow-hidden bg-[#050b18] lg:block lg:w-[54%]">
        <LoginStreetScene className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,11,24,0.6)_0%,rgba(5,11,24,0)_40%)]" />

        <div className="relative px-[44px] pt-[40px] xl:px-[52px] xl:pt-[44px]">
          {/* The badge sits beside the logo, so the headline and the lamps keep their room. */}
          <div className="flex flex-wrap items-center gap-x-[20px] gap-y-[12px]">
            <span className="inline-flex rounded-[10px] bg-[#ffffff] px-[16px] py-[18px]">
              <BrandLogo className="h-[32px]" />
            </span>
            <div className="inline-flex items-center gap-[8px] rounded-full border border-[rgba(251,191,36,0.25)] bg-[rgba(251,191,36,0.1)] px-[12px] py-[6px] text-[12px] font-bold uppercase tracking-[0.12em] text-[#fcd34d]">
              <ShieldCheck className="h-[16px] w-[16px]" />
              Authorized access
            </div>
          </div>

          <div className="mt-[32px] max-w-[700px]">
            <h1 className="text-[clamp(34px,5.4vh,44px)] font-extrabold leading-[1.1] tracking-[-0.02em] text-[#f8fafc] [text-wrap:balance]">
              One secure workspace for the city&apos;s{' '}
              <span className="text-[#fcd34d]">lighting</span> network.
            </h1>
            <p className="mt-[14px] max-w-[540px] text-[16px] leading-[1.6] text-[#cbd5e1]">
              Monitor lantern health, coordinate maintenance, and respond to incidents across Kuala
              Lumpur.
            </p>
          </div>
        </div>
      </aside>

      <main className="flex min-h-screen flex-1 flex-col px-[24px] sm:px-[9%]">
        <div className="my-auto w-full max-w-[400px] py-[40px]">
          <div className="mb-[32px] lg:hidden">
            <BrandLogo className="h-[44px]" />
          </div>

          <div className="text-[12px] font-bold uppercase tracking-[0.14em] text-[#b45309]">
            {mode === 'login' ? 'Welcome back' : 'Create an account'}
          </div>
          <h2 className="mt-[10px] text-[30px] font-extrabold leading-[1.15] tracking-[-0.02em] text-[#0f172a] sm:text-[34px] lg:text-[30px] xl:text-[34px]">
            {mode === 'login' ? 'Sign in to continue' : 'Register for access'}
          </h2>
          <p className="mt-[8px] text-[15px] leading-[1.5] text-[#64748b]">
            {mode === 'login'
              ? 'Enter your username and password.'
              : 'Choose a unique username and a secure password.'}
          </p>

          <form onSubmit={submit} className="mt-[24px] space-y-[18px]">
            <TextField
              icon={UserRound}
              label="Username"
              name="username"
              value={form.username}
              onChange={(event) =>
                setForm((current) => ({ ...current, username: event.target.value }))
              }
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
              <span className={FIELD_LABEL}>Password</span>
              <div className={FIELD_BOX}>
                <LockKeyhole className={FIELD_ICON} />
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  value={form.password}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, password: event.target.value }))
                  }
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  minLength="8"
                  maxLength="128"
                  placeholder="At least 8 characters"
                  required
                  className={FIELD_INPUT}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="text-[#94a3b8] transition hover:text-[#334155]"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="h-[18px] w-[18px]" />
                  ) : (
                    <Eye className="h-[18px] w-[18px]" />
                  )}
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
                onChange={(event) =>
                  setForm((current) => ({ ...current, confirmPassword: event.target.value }))
                }
                autoComplete="new-password"
                minLength="8"
                maxLength="128"
                placeholder="Repeat your password"
                required
              />
            )}

            {formError && (
              <div
                role="alert"
                className="rounded-[12px] border border-[#fecdd3] bg-[#fff1f2] px-[12px] py-[10px] text-[14px] font-semibold text-[#be123c]"
              >
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={mutation.isPending}
              className="!mt-[24px] flex h-[48px] w-full items-center justify-center gap-[8px] rounded-[12px] bg-[linear-gradient(180deg,#fcd34d,#fbbf24)] text-[15px] font-bold text-[#1c1300] shadow-[0_10px_30px_-10px_rgba(251,191,36,0.6)] transition hover:-translate-y-0.5 disabled:cursor-wait disabled:opacity-60"
            >
              {mutation.isPending
                ? mode === 'login'
                  ? 'Signing in…'
                  : 'Creating account…'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
              {!mutation.isPending && <ArrowRight className="h-[18px] w-[18px]" />}
            </button>
          </form>

          <div className="mt-[22px] border-t border-[#e2e8f0] pt-[18px] text-center text-[13px] text-[#475569]">
            {mode === 'login' ? 'Need an account?' : 'Already registered?'}
            <button
              type="button"
              onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
              className="ml-[6px] font-bold text-[#b45309] hover:text-[#92400e]"
            >
              {mode === 'login' ? 'Register' : 'Sign in'}
            </button>
          </div>
        </div>

        <div className="pb-[26px] text-[12px] text-[#94a3b8]">
          Dewan Bandaraya Kuala Lumpur · Operational monitoring system
        </div>
      </main>
    </div>
  );
}
