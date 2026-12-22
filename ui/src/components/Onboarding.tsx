import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, ExternalLink, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useI18n, LANGUAGES, type Lang } from '../i18n/index.js';
import { isThemePreference, useTheme } from '../theme.js';
import { useGitHubAuth } from '../hooks/useGitHubAuth.js';
import { useAgentSetup, type AgentStatus } from '../hooks/useAgentSetup.js';
import { VulgrBrand } from './VulgrMark.js';
import { DRAG } from './WindowChrome.js';

const STEPS = ['signin', 'prefs', 'install'] as const;

const QUIET = 'inline-flex items-center gap-1.5 text-[13px] text-zinc-500 hover:text-zinc-100 transition-colors';
const PRIMARY =
  'w-full h-10 flex items-center justify-center gap-2 rounded-lg bg-zinc-100 text-zinc-900 text-[13px] font-medium hover:bg-zinc-200 transition-colors disabled:opacity-50';
const ROW = 'h-11 flex items-center justify-between gap-3 border-b border-line text-[13px]';

const GithubIcon: React.FC<{ size?: number; className?: string }> = ({ size = 15, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
    <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
  </svg>
);

/** A setting's row: its name, and the current value opening a plain list. */
const SelectRow: React.FC<{
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}> = ({ label, value, options, onChange }) => (
  <label className={ROW}>
    <span className="text-zinc-500">{label}</span>
    <span className="relative flex items-center">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="appearance-none bg-transparent pr-5 text-zinc-200 [text-align-last:right] outline-none cursor-pointer"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown size={13} className="absolute right-0 text-zinc-500 pointer-events-none" />
    </span>
  </label>
);

/** An agent CLI: its name, and either a check or the way to install it. */
const AgentLine: React.FC<{ agent: AgentStatus }> = ({ agent }) => {
  const { t } = useI18n();
  const s = t.agentSetup;
  const { phase, install, cancel } = useAgentSetup({ check: false });
  const current = phase[agent.id] || 'idle';
  const action = 'text-zinc-200 hover:text-white transition-colors disabled:text-zinc-600';

  const runInstall = async () => {
    const result = await install(agent.id);
    if (result === 'installed') toast.success(s.installedToast(agent.name));
    else if (result === 'not-on-path') toast.warning(s.notFoundAfter(agent.name));
    else toast.error(s.failedToast(agent.name));
  };

  return (
    <div className={ROW}>
      <span className={agent.installed ? 'text-zinc-200' : 'text-zinc-500'}>{agent.name}</span>
      {agent.installed ? (
        <Check size={14} className="text-zinc-400" aria-label={s.installed} />
      ) : current === 'installing' ? (
        <button onClick={() => cancel(agent.id)} className={`${action} flex items-center gap-2`}>
          <Loader2 size={13} className="animate-spin" /> {s.cancel}
        </button>
      ) : agent.missing ? (
        <span className="text-zinc-600">{s.missing(agent.missing)}</span>
      ) : (
        <button onClick={() => void runInstall()} disabled={!agent.command} className={action} title={agent.command ?? undefined}>
          {current === 'failed' ? s.retry : s.install}
        </button>
      )}
    </div>
  );
};

const AgentList: React.FC = () => {
  const { agents } = useAgentSetup();
  return (
    <div className="max-h-[42vh] overflow-y-auto border-t border-line">
      {agents.map((agent) => (
        <AgentLine key={agent.id} agent={agent} />
      ))}
    </div>
  );
};

const ONBOARDED_KEY = 'vulgr.onboarded';

export const shouldShowOnboarding = (): boolean => {
  try {
    return localStorage.getItem(ONBOARDED_KEY) !== '1';
  } catch {
    return false;
  }
};

/** First launch: three short screens. The tour of the app lives in the guide (F1). */
export const Onboarding: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const { t, lang, setLang } = useI18n();
  const { preference, setPreference } = useTheme();
  const { state, login, cancel, openProfile } = useGitHubAuth();
  const [index, setIndex] = useState(0);
  const [copied, setCopied] = useState(false);
  const step = STEPS[index];
  const isFirst = index === 0;
  const isLast = index === STEPS.length - 1;
  const user = state.status === 'signed-in' ? state.user : null;
  const pending = state.status === 'pending' ? state : null;
  // The first screen waits for a decision: sign in, or "continue without".
  const blockedOnSignIn = step === 'signin' && !user;

  const finish = useCallback(() => {
    try {
      localStorage.setItem(ONBOARDED_KEY, '1');
    } catch {}
    onDone();
  }, [onDone]);

  const next = useCallback(() => (isLast ? finish() : setIndex((i) => i + 1)), [isLast, finish]);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  // GitHub's page asks for the code: put it on the clipboard as soon as it exists.
  const copyCode = useCallback((code: string) => {
    navigator.clipboard.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }, []);
  useEffect(() => {
    if (pending?.userCode) copyCode(pending.userCode);
  }, [pending?.userCode, copyCode]);

  // Take keyboard focus from the command box underneath, so keys drive this flow
  // instead of typing into a terminal.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    rootRef.current?.focus();
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    const tag = (e.target as HTMLElement).tagName;
    // Enter on a focused button already clicks it, and a list keeps its own keys.
    if (tag === 'SELECT' || (e.key === 'Enter' && tag === 'BUTTON')) return;
    if (blockedOnSignIn) {
      if (e.key === 'Enter' && state.status === 'signed-out') void login();
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'Enter') next();
    if (e.key === 'ArrowLeft') back();
  };

  const o = t.onboarding;
  const s = o.signin;
  const line =
    step === 'prefs' ? o.prefs.title : step === 'install' ? o.install.title : pending ? s.codeBody : user ? s.welcomeUser(user.name || user.login) : s.tagline;

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-[100] overflow-y-auto bg-shell font-sans select-none outline-none animate-overlay-in"
    >
      <div className="fixed inset-x-0 top-0 h-10" style={DRAG} />

      <div className="mx-auto w-[min(340px,86vw)] pt-[22vh] pb-10 flex flex-col items-center text-center">
        <VulgrBrand className="[&]:text-zinc-200" />

        <div key={`${step}-${state.status}`} className="w-full animate-overlay-in">
          <p className="mt-5 text-[14px] leading-relaxed text-zinc-500">{line}</p>

          {step === 'signin' && !user && !pending && (
            <div className="mt-10">
              <button onClick={() => void login()} disabled={state.status === 'loading'} className={PRIMARY}>
                <GithubIcon size={15} /> {s.continueWithGitHub}
              </button>
              {state.status === 'signed-out' && state.error && (
                <p className="mt-3 text-[13px] text-red-400">{t.profile.errors[state.error] ?? state.error}</p>
              )}
              <button onClick={next} className={`${QUIET} mt-4`}>
                {s.skipForNow}
              </button>
            </div>
          )}

          {step === 'signin' && pending && (
            <div className="mt-8">
              <div className="font-mono text-[28px] tracking-[0.12em] text-zinc-100 select-text">{pending.userCode}</div>
              <div className="mt-3 flex items-center justify-center gap-1.5 text-[13px] text-zinc-500">
                <Loader2 size={13} className="animate-spin" /> {t.profile.waiting}
              </div>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
                <button onClick={() => copyCode(pending.userCode)} className={QUIET}>
                  {copied ? <Check size={13} /> : <Copy size={13} />} {t.profile.copyCode}
                </button>
                <button onClick={() => openProfile(pending.verificationUri)} className={QUIET}>
                  <ExternalLink size={13} /> {s.reopen}
                </button>
                <button onClick={cancel} className={QUIET}>
                  {t.common.cancel}
                </button>
              </div>
            </div>
          )}

          {step === 'prefs' && (
            <div className="mt-8 border-t border-line text-left">
              <SelectRow
                label={o.prefs.language}
                value={lang}
                options={LANGUAGES.map((l) => ({ value: l.value, label: l.label }))}
                onChange={(v) => setLang(v as Lang)}
              />
              <SelectRow
                label={o.prefs.theme}
                value={preference}
                options={[
                  { value: 'vulgr-dark', label: 'Vulgr Dark' },
                  { value: 'dark', label: t.settings.themeDark },
                  { value: 'light', label: t.settings.themeLight },
                  { value: 'system', label: t.settings.themeSystem },
                ]}
                onChange={(v) => isThemePreference(v) && setPreference(v)}
              />
            </div>
          )}

          {step === 'install' && (
            <div className="mt-8 text-left">
              <AgentList />
            </div>
          )}

          {!blockedOnSignIn && (
            <div className="mt-8">
              <button onClick={next} className={PRIMARY}>
                {isLast ? o.finish : o.next}
              </button>
              {!isFirst && (
                <button onClick={back} className={`${QUIET} mt-4`}>
                  {o.back}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
