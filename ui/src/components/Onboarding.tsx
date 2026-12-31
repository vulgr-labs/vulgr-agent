import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useI18n, LANGUAGES } from '../i18n/index.js';
import { useTheme, type ThemePreference } from '../theme.js';
import { getThemeDef } from '../themes.js';
import { OCTOPUS_COLORS, setAmbience, useAmbience } from '../ambience.js';
import { useGitHubAuth } from '../hooks/useGitHubAuth.js';
import { useAgentSetup, type AgentStatus } from '../hooks/useAgentSetup.js';
import { AgentMark } from './AgentLogo.js';
import { ThemeMiniature } from './ThemeMiniature.js';
import { VulgrBrand } from './VulgrMark.js';
import { DRAG } from './WindowChrome.js';
import { OctopusBackdrop } from './micro/OctopusBackdrop.js';
import type { Lead } from './micro/octopusMotion.js';

const STEPS = ['signin', 'prefs', 'install'] as const;

/** Where the octopus keeps to on each screen: beside the words, and somewhere else every time, so it swims along. */
const POSTS: Record<(typeof STEPS)[number], Lead> = {
  signin: { x: 0.46, y: 0.24, size: 0.92 },
  prefs: { x: 0.62, y: 0.38, size: 0.92 },
  install: { x: 0.45, y: 0.14, size: 0.92 },
};
/** How long the way out takes: the octopus shoots up while the app comes in underneath. */
const LEAVE_MS = 1000;

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-fg/30';
const QUIET = `inline-flex items-center gap-1.5 rounded-md text-[13px] text-zinc-400 hover:text-zinc-100 transition-colors ${FOCUS}`;
const PRIMARY = `h-11 inline-flex items-center justify-center gap-2.5 rounded-xl bg-zinc-100 px-5 text-[14px] font-medium text-zinc-900 hover:bg-white transition-colors disabled:opacity-50 ${FOCUS}`;
const TITLE = 'text-balance text-[38px] font-medium leading-[1.12] tracking-[-0.025em] text-zinc-50';
const LABEL = 'text-[12.5px] text-zinc-500';

const GithubIcon: React.FC<{ size?: number; className?: string }> = ({ size = 15, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
    <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
  </svg>
);

/** The code to type on GitHub's page, one tile per character; a click copies it. */
const CodeTiles: React.FC<{ code: string; onCopy: () => void; title: string }> = ({ code, onCopy, title }) => (
  <button type="button" onClick={onCopy} title={title} aria-label={`${code}. ${title}`} className={`flex items-center gap-1.5 rounded-xl ${FOCUS}`}>
    {Array.from(code).map((char, i) =>
      char === '-' ? (
        <span key={i} className="h-[2px] w-2.5 rounded-full bg-zinc-600" aria-hidden />
      ) : (
        <span key={i} className="flex h-[52px] w-10 items-center justify-center rounded-[10px] bg-fg/[0.07] font-mono text-[22px] text-zinc-50" aria-hidden>
          {char}
        </span>
      )
    )}
  </button>
);

/** Language, theme and the octopus's colour. All of it applies at once, on the screen itself. */
const Preferences: React.FC = () => {
  const { t, lang, setLang } = useI18n();
  const { preference, setPreference } = useTheme();
  const { octopusColor } = useAmbience();
  const themes: { id: ThemePreference; label: string }[] = [
    { id: 'vulgr-dark', label: 'Vulgr Dark' },
    { id: 'dark', label: t.settings.themeDark },
    { id: 'light', label: t.settings.themeLight },
    { id: 'system', label: t.settings.themeSystem },
  ];
  return (
    <div className="space-y-6">
      <div role="group" aria-label={t.onboarding.prefs.language}>
        <div className={LABEL}>{t.onboarding.prefs.language}</div>
        <div className="-ml-2.5 mt-1.5 flex flex-wrap gap-0.5">
          {LANGUAGES.map((l) => (
            <button
              key={l.value}
              type="button"
              onClick={() => setLang(l.value)}
              aria-pressed={lang === l.value}
              className={`h-8 rounded-lg px-2.5 text-[13px] transition-colors ${FOCUS} ${lang === l.value ? 'bg-fg/[0.1] text-zinc-50' : 'text-zinc-400 hover:text-zinc-100'}`}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <div role="group" aria-label={t.onboarding.prefs.theme}>
        <div className={LABEL}>{t.onboarding.prefs.theme}</div>
        <div className="mt-2.5 grid grid-cols-4 gap-3">
          {themes.map(({ id, label }) => (
            <button key={id} type="button" onClick={() => setPreference(id)} aria-pressed={preference === id} className={`group rounded-[10px] text-left ${FOCUS}`}>
              <span
                className={`block h-[62px] overflow-hidden rounded-[10px] transition-shadow ${
                  preference === id ? 'shadow-[0_0_0_2px_var(--shell),0_0_0_4px_var(--color-zinc-100)]' : 'shadow-[0_0_0_1px_color-mix(in_srgb,var(--fg-overlay)_14%,transparent)]'
                }`}
              >
                {id === 'system' ? (
                  <span className="flex h-full">
                    <ThemeMiniature def={getThemeDef('vulgr-dark')} className="w-1/2" />
                    <ThemeMiniature def={getThemeDef('light')} className="w-1/2" />
                  </span>
                ) : (
                  <ThemeMiniature def={getThemeDef(id)} />
                )}
              </span>
              <span className={`mt-2 block truncate text-[12px] transition-colors ${preference === id ? 'text-zinc-100' : 'text-zinc-500 group-hover:text-zinc-300'}`}>{label}</span>
            </button>
          ))}
        </div>
      </div>
      <div role="group" aria-label={t.onboarding.prefs.octopus}>
        <div className={LABEL}>{t.onboarding.prefs.octopus}</div>
        <div className="mt-2.5 flex items-center gap-3">
          {OCTOPUS_COLORS.map((color) => {
            const on = color.toLowerCase() === octopusColor.toLowerCase();
            return (
              <button
                key={color}
                type="button"
                onClick={() => setAmbience({ octopusColor: color })}
                aria-label={color}
                aria-pressed={on}
                className={`size-6 rounded-full transition-transform hover:scale-110 motion-reduce:transition-none ${FOCUS}`}
                style={{ background: color, boxShadow: on ? `0 0 0 2px var(--shell), 0 0 0 4px ${color}` : undefined }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};

/** An agent CLI: its logo and name, and either its version or the way to install it. */
const AgentLine: React.FC<{ agent: AgentStatus }> = ({ agent }) => {
  const { t } = useI18n();
  const s = t.agentSetup;
  const { phase, log, install, cancel } = useAgentSetup({ check: false });
  const current = phase[agent.id] || 'idle';
  const busy = current === 'installing';
  const lastLine = (log[agent.id] || '').trim().split('\n').pop();
  // While it installs, what the installer says; right after, how to sign in; otherwise who makes it.
  const detail = busy ? lastLine || s.installing : current === 'done' && agent.installed ? s.signInHint(agent.login) : agent.vendor;

  const runInstall = async () => {
    const result = await install(agent.id);
    if (result === 'installed') toast.success(s.installedToast(agent.name));
    else if (result === 'not-on-path') toast.warning(s.notFoundAfter(agent.name));
    else toast.error(s.failedToast(agent.name));
  };
  const pill = `h-8 inline-flex flex-shrink-0 items-center gap-2 rounded-lg px-3 text-[12.5px] transition-colors ${FOCUS}`;

  return (
    <li className="flex h-[52px] items-center gap-3.5">
      <AgentMark id={agent.id} name={agent.name} size={22} dim={!agent.installed && !busy} />
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[14px] leading-5 ${agent.installed || busy ? 'text-zinc-100' : 'text-zinc-400'}`}>{agent.name}</span>
        <span className="block truncate text-[12px] leading-4 text-zinc-500">{detail}</span>
      </span>
      {agent.installed ? (
        <span className="flex flex-shrink-0 items-center gap-2 text-[12px] tabular-nums text-zinc-500">
          {agent.version}
          <Check size={15} className="text-emerald-400" aria-label={s.installed} />
        </span>
      ) : busy ? (
        <button type="button" onClick={() => cancel(agent.id)} className={`${pill} text-zinc-300 hover:bg-fg/[0.07]`}>
          <Loader2 size={13} className="animate-spin" /> {s.cancel}
        </button>
      ) : agent.missing ? (
        <span className="flex-shrink-0 text-[12px] text-zinc-500">{s.missing(agent.missing)}</span>
      ) : (
        <button
          type="button"
          onClick={() => void runInstall()}
          disabled={!agent.command}
          title={agent.command ?? undefined}
          className={`${pill} bg-fg/[0.09] text-zinc-100 hover:bg-fg/[0.15] disabled:opacity-40`}
        >
          {current === 'failed' ? s.retry : s.install}
        </button>
      )}
    </li>
  );
};

const AgentList: React.FC = () => {
  const { t } = useI18n();
  const { agents } = useAgentSetup();
  return (
    <div>
      <div className={`${LABEL} tabular-nums`} aria-live="polite">
        {agents.length ? t.agentSetup.summary(agents.filter((a) => a.installed).length, agents.length) : t.agentSetup.checking}
      </div>
      <ul className="-mr-3 mt-2 h-[312px] max-h-[52vh] overflow-y-auto pr-3">
        {agents.length
          ? agents.map((agent) => <AgentLine key={agent.id} agent={agent} />)
          : Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="flex h-[52px] animate-pulse items-center gap-3.5 motion-reduce:animate-none" aria-hidden>
                <span className="size-[22px] rounded-md bg-fg/[0.07]" />
                <span className="h-3 w-32 rounded-full bg-fg/[0.07]" />
              </li>
            ))}
      </ul>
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

/**
 * First launch: three short screens beside a big octopus that swims up from below, moves along with every
 * step and at the end shoots away, leaving the app. The tour of the app lives in the guide (F1).
 */
export const Onboarding: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const { t } = useI18n();
  const { octopusColor } = useAmbience();
  const { state, login, cancel, openProfile } = useGitHubAuth();
  const [index, setIndex] = useState(0);
  const [copied, setCopied] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [still] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const step = STEPS[index];
  const isLast = index === STEPS.length - 1;
  const user = state.status === 'signed-in' ? state.user : null;
  const pending = state.status === 'pending' ? state : null;
  // The first screen waits for a decision: sign in, or "continue without".
  const blockedOnSignIn = step === 'signin' && !user;

  const lead = useMemo(() => ({ ...POSTS[step], leaving, still }), [step, leaving, still]);

  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (!leaving) return undefined;
    const timer = setTimeout(() => done.current(), still ? 0 : LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leaving, still]);
  const finish = useCallback(() => {
    try {
      localStorage.setItem(ONBOARDED_KEY, '1');
    } catch {}
    setLeaving(true);
  }, []);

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
  // instead of typing into a terminal. Also after a step, whose button is gone by then.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    rootRef.current?.focus();
  }, [step]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (leaving) return;
    // Enter on a focused button already clicks it.
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'BUTTON') return;
    if (blockedOnSignIn) {
      if (e.key === 'Enter' && state.status === 'signed-out') void login();
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'Enter') next();
    if (e.key === 'ArrowLeft') back();
  };

  const o = t.onboarding;
  const s = o.signin;
  const title = step === 'prefs' ? o.prefs.title : step === 'install' ? o.install.title : user ? s.welcomeUser(user.name || user.login) : s.tagline;

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      data-leaving={leaving || undefined}
      className="welcome fixed inset-0 z-[100] overflow-hidden bg-shell font-sans select-none outline-none"
    >
      <OctopusBackdrop color={octopusColor} paused={false} lead={lead} />

      <div className="welcome-content absolute inset-0 overflow-y-auto">
        <div className="flex min-h-full flex-col pb-10 pl-[clamp(56px,8vw,150px)] pt-14 [@media(max-height:700px)]:pb-6 [@media(max-height:700px)]:pt-11">
          <VulgrBrand className="flex-shrink-0 self-start [&]:text-zinc-400" />

          <div className="flex flex-1 items-center py-6 [@media(max-height:700px)]:py-2">
            <div data-calm key={`${step}-${pending ? 'code' : user ? 'user' : 'start'}`} className="welcome-step w-[420px]" data-first={step === 'signin' && !pending && !user ? true : undefined}>
              {step === 'signin' && user && <img src={user.avatarUrl} alt="" draggable={false} className="mb-5 size-14 rounded-full" />}
              <h1 className={TITLE}>{title}</h1>

              {step === 'signin' && !user && !pending && (
                <div className="mt-9">
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
                    <button type="button" onClick={() => void login()} disabled={state.status === 'loading'} className={PRIMARY}>
                      <GithubIcon size={17} /> {s.continueWithGitHub}
                    </button>
                    <button type="button" onClick={next} className={QUIET}>
                      {s.skipForNow}
                    </button>
                  </div>
                  {state.status === 'signed-out' && state.error && (
                    <p role="alert" className="mt-4 text-[13px] text-red-400">{t.profile.errors[state.error] ?? state.error}</p>
                  )}
                </div>
              )}

              {step === 'signin' && pending && (
                <div className="mt-5">
                  <p className="max-w-[360px] text-[14px] leading-relaxed text-zinc-400">{s.codeBody}</p>
                  <div className="mt-7">
                    <CodeTiles code={pending.userCode} onCopy={() => copyCode(pending.userCode)} title={t.profile.copyCode} />
                  </div>
                  <div className="mt-5 flex items-center gap-2 text-[13px] text-zinc-400">
                    <Loader2 size={13} className="animate-spin" /> {t.profile.waiting}
                  </div>
                  <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2">
                    <button type="button" onClick={() => copyCode(pending.userCode)} className={QUIET}>
                      {copied ? <Check size={13} /> : <Copy size={13} />} {t.profile.copyCode}
                    </button>
                    <button type="button" onClick={() => openProfile(pending.verificationUri)} className={QUIET}>
                      <ExternalLink size={13} /> {s.reopen}
                    </button>
                    <button type="button" onClick={cancel} className={QUIET}>
                      {t.common.cancel}
                    </button>
                  </div>
                </div>
              )}

              {step === 'prefs' && <div className="mt-7"><Preferences /></div>}
              {step === 'install' && <div className="mt-5"><AgentList /></div>}

              {!blockedOnSignIn && (
                <div className="mt-9 flex items-center gap-6">
                  <button type="button" onClick={next} className={`${PRIMARY} min-w-[132px]`}>
                    {isLast ? o.finish : o.next}
                  </button>
                  {index > 0 && (
                    <button type="button" onClick={back} className={QUIET}>
                      {o.back}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* The steps, as the dashes the octopus is drawn with. */}
          <div className="flex flex-shrink-0 gap-1.5" role="img" aria-label={`${index + 1} / ${STEPS.length}`}>
            {STEPS.map((id, i) => (
              <span
                key={id}
                className={`h-[3px] rounded-full transition-all duration-500 ease-out motion-reduce:transition-none ${i === index ? 'w-8' : 'w-3 bg-fg/[0.16]'}`}
                style={i === index ? { background: octopusColor } : undefined}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="absolute inset-x-0 top-0 h-10" style={DRAG} />
    </div>
  );
};
