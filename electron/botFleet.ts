import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BotError, BotManager, type BotHost, type BotView } from './botManager.js';

/** `main` is the bot from before there could be several; its chat stays in the old file. */
export const BOT_ID = /^(main|bot-[a-f0-9]{12})$/;
export const MAX_BOTS = 12;

export interface FleetBotView extends BotView {
  id: string;
}

/** The app's side of every bot; `changed` and `notify` say which bot spoke. */
export interface FleetHost extends Omit<BotHost, 'changed' | 'notify'> {
  changed: (view: FleetBotView) => void;
  listChanged: (views: FleetBotView[]) => void;
  notify: (title: string, body: string) => void;
}

/** The user's bots: each has its own chat, tasks and profile in its own file; the list of ids keeps their order. */
export class BotFleet {
  private readonly bots = new Map<string, BotManager>();
  private started = false;

  constructor(private readonly host: FleetHost, private readonly dir: string) {
    let ids: string[] = [];
    try {
      const raw = JSON.parse(readFileSync(this.indexPath, 'utf8')) as { ids?: unknown };
      if (Array.isArray(raw.ids)) ids = raw.ids.filter((id): id is string => typeof id === 'string' && BOT_ID.test(id));
    } catch {
      // No list yet: the one bot from before, or a fresh install.
    }
    for (const id of new Set(ids.length ? ids : ['main']).values()) this.add(id);
    if (this.bots.size > MAX_BOTS) for (const id of [...this.bots.keys()].slice(MAX_BOTS)) this.bots.delete(id);
  }

  private get indexPath(): string {
    return join(this.dir, 'bots.json');
  }

  private statePath(id: string): string {
    return id === 'main' ? join(this.dir, 'bot-state.json') : join(this.dir, 'bots', id + '.json');
  }

  private add(id: string): BotManager {
    const manager: BotManager = new BotManager({
      ...this.host,
      changed: (state) => this.host.changed({ ...state, id }),
      notify: (title, body) => this.host.notify(manager.view().profile.name + ' · ' + title, body),
    }, this.statePath(id));
    this.bots.set(id, manager);
    if (this.started) manager.start();
    return manager;
  }

  private saveIndex(): void {
    writeFileSync(this.indexPath, JSON.stringify({ ids: [...this.bots.keys()] }), { mode: 0o600 });
    this.host.listChanged(this.list());
  }

  start(): void {
    this.started = true;
    for (const bot of this.bots.values()) bot.start();
  }

  stopAll(): void {
    for (const bot of this.bots.values()) bot.stopAll();
  }

  list(): FleetBotView[] {
    return [...this.bots].map(([id, bot]) => ({ ...bot.view(), id }));
  }

  get(id: string): BotManager {
    const bot = this.bots.get(id);
    if (!bot) throw new BotError('bot-missing');
    return bot;
  }

  /** Where requests from GitHub, Linear, Slack and the phone go when no bot looks after the project: the first one. */
  primary(): BotManager {
    return this.bots.values().next().value as BotManager;
  }

  /** The bot that looks after a project, for a request about it from outside; the first one when none was given it. */
  forProject(cwd: string): BotManager {
    return [...this.bots.values()].find((bot) => bot.view().profile.projects.includes(cwd)) ?? this.primary();
  }

  create(profile: unknown): FleetBotView {
    if (this.bots.size >= MAX_BOTS) throw new BotError('bot-limit');
    mkdirSync(join(this.dir, 'bots'), { recursive: true, mode: 0o700 });
    let id: string;
    do id = 'bot-' + randomBytes(6).toString('hex'); while (this.bots.has(id) || existsSync(this.statePath(id)));
    const bot = this.add(id);
    bot.setProfile(profile);
    this.saveIndex();
    return { ...bot.view(), id };
  }

  /**
   * Stops the bot's running tasks and forgets its chat; worktrees stay on disk.
   * Removing the last bot leaves a fresh, untouched one, since requests from outside need somewhere to go.
   */
  remove(id: string): void {
    const bot = this.get(id);
    bot.dispose();
    this.bots.delete(id);
    rmSync(this.statePath(id), { force: true });
    if (!this.bots.size) {
      rmSync(this.statePath('main'), { force: true });
      this.add('main');
    }
    this.saveIndex();
  }

  /** The Subchat runner names a task's worktree; only the bot that owns the task keeps it. */
  workspace(taskId: string, path: string): void {
    for (const bot of this.bots.values()) bot.workspace(taskId, path);
  }
}
