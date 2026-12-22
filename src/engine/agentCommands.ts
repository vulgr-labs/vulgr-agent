import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import os from 'node:os';
import { BUILTIN_SKILLS } from './sharedSkills.js';

export interface AgentCliCommand {
  name: string; // e.g. "vast-ai", "goal", "compact", "git:commit_all"
  label: string; // Display label
  description: string; // Brief description
  category: 'skill' | 'builtin' | 'mcp' | 'custom';
  agent: string; // 'agy' | 'claude' | 'codex' | 'cursor' | 'opencode' | 'gemini' | 'all'
  usage?: string; // e.g. "/vast-ai [prompt]"
}

/** Built-in Antigravity / AGY slash commands */
const AGY_BUILTIN_COMMANDS: AgentCliCommand[] = [
  {
    name: 'goal',
    label: 'Goal',
    description: 'Extra thorough execution for long-running autonomous tasks until goal is achieved.',
    category: 'builtin',
    agent: 'agy',
    usage: '/goal <task description>',
  },
  {
    name: 'plan',
    label: 'Plan',
    description: 'Careful step-by-step implementation planning before touching code.',
    category: 'builtin',
    agent: 'agy',
    usage: '/plan <feature or task>',
  },
  {
    name: 'schedule',
    label: 'Schedule',
    description: 'Schedule a one-time timer or recurring cron job notification.',
    category: 'builtin',
    agent: 'agy',
    usage: '/schedule <interval or prompt>',
  },
  {
    name: 'browser',
    label: 'Browser',
    description: 'Web browsing, searching, and web application automation.',
    category: 'builtin',
    agent: 'agy',
    usage: '/browser <url or query>',
  },
  {
    name: 'compact',
    label: 'Compact',
    description: 'Compact conversation context to free up context window space.',
    category: 'builtin',
    agent: 'agy',
    usage: '/compact',
  },
  {
    name: 'grill-me',
    label: 'Grill Me',
    description: 'Interactive interview to align on plan and resolve design decisions.',
    category: 'builtin',
    agent: 'agy',
    usage: '/grill-me',
  },
  {
    name: 'teamwork',
    label: 'Teamwork',
    description: 'Deploy a team of autonomous subagents working together on complex tasks.',
    category: 'builtin',
    agent: 'agy',
    usage: '/teamwork <project goal>',
  },
  {
    name: 'learn',
    label: 'Learn',
    description: 'Persist learnings, rules, and corrected behaviors for future sessions.',
    category: 'builtin',
    agent: 'agy',
    usage: '/learn <instruction or guideline>',
  },
  {
    name: 'boost',
    label: 'Boost',
    description: 'Deep thinking, strategic planning, multiple perspectives, and rigorous verification.',
    category: 'builtin',
    agent: 'agy',
    usage: '/boost <complex objective>',
  },
  {
    name: 'stats',
    label: 'Stats',
    description: 'Show session token consumption, tool metrics, and costs.',
    category: 'builtin',
    agent: 'agy',
    usage: '/stats',
  },
  {
    name: 'clear',
    label: 'Clear',
    description: 'Clear the active chat conversation history.',
    category: 'builtin',
    agent: 'agy',
    usage: '/clear',
  },
];

/** Built-in Claude Code slash commands */
const CLAUDE_BUILTIN_COMMANDS: AgentCliCommand[] = [
  {
    name: 'help',
    label: 'Help',
    description: 'Show available commands, options, and usage instructions.',
    category: 'builtin',
    agent: 'claude',
    usage: '/help',
  },
  {
    name: 'compact',
    label: 'Compact',
    description: 'Compact conversation to save context window space.',
    category: 'builtin',
    agent: 'claude',
    usage: '/compact',
  },
  {
    name: 'cost',
    label: 'Cost',
    description: 'Display token consumption, context usage, and dollar cost.',
    category: 'builtin',
    agent: 'claude',
    usage: '/cost',
  },
  {
    name: 'clear',
    label: 'Clear',
    description: 'Reset conversation history and start a fresh session.',
    category: 'builtin',
    agent: 'claude',
    usage: '/clear',
  },
  {
    name: 'doctor',
    label: 'Doctor',
    description: 'Check agent installation, environment health, and connectivity.',
    category: 'builtin',
    agent: 'claude',
    usage: '/doctor',
  },
  {
    name: 'init',
    label: 'Init',
    description: 'Initialize or update CLAUDE.md project guide and architecture rules.',
    category: 'builtin',
    agent: 'claude',
    usage: '/init',
  },
  {
    name: 'review',
    label: 'Review',
    description: 'Review git diff, uncommitted modifications, and branch state.',
    category: 'builtin',
    agent: 'claude',
    usage: '/review',
  },
  {
    name: 'pr',
    label: 'Pull Request',
    description: 'Generate pull request summary, commit breakdown, and test evidence.',
    category: 'builtin',
    agent: 'claude',
    usage: '/pr',
  },
  {
    name: 'bug',
    label: 'Bug Report',
    description: 'Analyze an issue and generate reproduction steps and debugging plan.',
    category: 'builtin',
    agent: 'claude',
    usage: '/bug <description>',
  },
  {
    name: 'model',
    label: 'Model',
    description: 'Switch between Claude models (Sonnet, Opus, Haiku).',
    category: 'builtin',
    agent: 'claude',
    usage: '/model',
  },
  {
    name: 'memory',
    label: 'Memory',
    description: 'View and update persistent project memory and directives.',
    category: 'builtin',
    agent: 'claude',
    usage: '/memory',
  },
];

/** Built-in OpenAI Codex slash commands */
const CODEX_BUILTIN_COMMANDS: AgentCliCommand[] = [
  {
    name: 'help',
    label: 'Help',
    description: 'Show available Codex CLI commands and execution modes.',
    category: 'builtin',
    agent: 'codex',
    usage: '/help',
  },
  {
    name: 'review',
    label: 'Review',
    description: 'Adversarial code review verifying modifications against test suite.',
    category: 'builtin',
    agent: 'codex',
    usage: '/review',
  },
  {
    name: 'diff',
    label: 'Diff',
    description: 'Inspect current uncommitted git changes and status.',
    category: 'builtin',
    agent: 'codex',
    usage: '/diff',
  },
  {
    name: 'commit',
    label: 'Commit',
    description: 'Draft atomic Conventional Commit message from staged diff.',
    category: 'builtin',
    agent: 'codex',
    usage: '/commit',
  },
  {
    name: 'test',
    label: 'Test',
    description: 'Execute test runner and repair failing assertions.',
    category: 'builtin',
    agent: 'codex',
    usage: '/test',
  },
  {
    name: 'plan',
    label: 'Plan',
    description: 'Draft architectural blueprint before modifying codebase.',
    category: 'builtin',
    agent: 'codex',
    usage: '/plan',
  },
  {
    name: 'reset',
    label: 'Reset',
    description: 'Reset conversation session state and memory.',
    category: 'builtin',
    agent: 'codex',
    usage: '/reset',
  },
  {
    name: 'status',
    label: 'Status',
    description: 'Display model status, token consumption, and rate limits.',
    category: 'builtin',
    agent: 'codex',
    usage: '/status',
  },
];

/** Built-in Cursor CLI commands */
const CURSOR_BUILTIN_COMMANDS: AgentCliCommand[] = [
  {
    name: 'edit',
    label: 'Edit',
    description: 'Edit specific files, functions, or UI components.',
    category: 'builtin',
    agent: 'cursor',
    usage: '/edit <file or instruction>',
  },
  {
    name: 'generate',
    label: 'Generate',
    description: 'Generate new functions, tests, or mock datasets.',
    category: 'builtin',
    agent: 'cursor',
    usage: '/generate <spec>',
  },
  {
    name: 'review',
    label: 'Review',
    description: 'Audit uncommitted diff and highlight potential edge cases.',
    category: 'builtin',
    agent: 'cursor',
    usage: '/review',
  },
  {
    name: 'test',
    label: 'Test',
    description: 'Execute test suite and diagnose failures.',
    category: 'builtin',
    agent: 'cursor',
    usage: '/test',
  },
  {
    name: 'explain',
    label: 'Explain',
    description: 'Explain codebase flow, data structures, and architecture.',
    category: 'builtin',
    agent: 'cursor',
    usage: '/explain',
  },
  {
    name: 'fix',
    label: 'Fix',
    description: 'Diagnose runtime errors and apply targeted bug fixes.',
    category: 'builtin',
    agent: 'cursor',
    usage: '/fix <error or stack trace>',
  },
];

/** Built-in OpenCode / Gemini commands */
const OPENCODE_BUILTIN_COMMANDS: AgentCliCommand[] = [
  {
    name: 'help',
    label: 'Help',
    description: 'Show available OpenCode commands and utilities.',
    category: 'builtin',
    agent: 'opencode',
    usage: '/help',
  },
  {
    name: 'explain',
    label: 'Explain',
    description: 'Explain codebase components, data flow, and architecture.',
    category: 'builtin',
    agent: 'opencode',
    usage: '/explain',
  },
  {
    name: 'refactor',
    label: 'Refactor',
    description: 'Refactor code surgically for better maintainability and performance.',
    category: 'builtin',
    agent: 'opencode',
    usage: '/refactor',
  },
  {
    name: 'test',
    label: 'Test',
    description: 'Generate unit tests for specified files or symbols.',
    category: 'builtin',
    agent: 'opencode',
    usage: '/test',
  },
  {
    name: 'summarize',
    label: 'Summarize',
    description: 'Summarize recent commits and uncommitted modifications.',
    category: 'builtin',
    agent: 'opencode',
    usage: '/summarize',
  },
];

/**
 * Extracts frontmatter `name` and `description` from a SKILL.md file.
 */
export function parseSkillMarkdown(content: string, defaultName: string): { name: string; description: string } {
  let name = defaultName;
  let description = '';

  const frontmatterMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (frontmatterMatch) {
    const yaml = frontmatterMatch[1];
    const nameMatch = yaml.match(/^name:\s*(.+)$/m);
    if (nameMatch && nameMatch[1].trim()) {
      name = nameMatch[1].trim().replace(/^['"]|['"]$/g, '');
    }
    const descMatch = yaml.match(/^description:\s*(.+)$/m);
    if (descMatch && descMatch[1].trim()) {
      description = descMatch[1].trim().replace(/^['"]|['"]$/g, '');
    }
  }

  // Fallback: search for first markdown heading if description empty
  if (!description) {
    const lines = content.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('# ') && !name) {
        name = trimmed.replace(/^#\s*/, '').trim();
      } else if (trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('---')) {
        description = trimmed.slice(0, 150);
        break;
      }
    }
  }

  return { name, description };
}

/**
 * Scans a folder containing skill subdirectories (each containing a SKILL.md).
 */
export function scanSkillsDirectory(dirPath: string, agent: string): AgentCliCommand[] {
  const commands: AgentCliCommand[] = [];
  if (!existsSync(dirPath)) return commands;

  try {
    const entries = readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const skillName = entry.name;
      const skillMdPath = join(dirPath, skillName, 'SKILL.md');
      if (existsSync(skillMdPath)) {
        try {
          const content = readFileSync(skillMdPath, 'utf-8');
          const { name, description } = parseSkillMarkdown(content, skillName);
          commands.push({
            name: name || skillName,
            label: name || skillName,
            description: description || `Skill: ${skillName}`,
            category: 'skill',
            agent,
            usage: `/${name || skillName}`,
          });
        } catch {
          commands.push({
            name: skillName,
            label: skillName,
            description: `Skill: ${skillName}`,
            category: 'skill',
            agent,
            usage: `/${skillName}`,
          });
        }
      }
    }
  } catch {}

  return commands;
}

/**
 * Discovers available slash commands, tools, and skills for the chosen CLI agent.
 */
export function getAgentCommands(agent: string, cwd?: string): AgentCliCommand[] {
  const home = os.homedir();
  const normalizedAgent = (agent || 'claude').toLowerCase();
  const results: AgentCliCommand[] = [];
  const seen = new Set<string>();

  const add = (cmd: AgentCliCommand) => {
    const key = cmd.name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      results.push(cmd);
    }
  };

  // 1. Built-in Agent Commands
  if (normalizedAgent === 'agy' || normalizedAgent === 'gemini') {
    AGY_BUILTIN_COMMANDS.forEach(add);
  } else if (normalizedAgent === 'claude') {
    CLAUDE_BUILTIN_COMMANDS.forEach(add);
  } else if (normalizedAgent === 'codex') {
    CODEX_BUILTIN_COMMANDS.forEach(add);
  } else if (normalizedAgent === 'cursor') {
    CURSOR_BUILTIN_COMMANDS.forEach(add);
  } else if (normalizedAgent === 'opencode') {
    OPENCODE_BUILTIN_COMMANDS.forEach(add);
  } else {
    // Custom / Fallback
    AGY_BUILTIN_COMMANDS.slice(0, 4).forEach((c) => add({ ...c, agent }));
  }

  // 2. Discover Agent-specific Skills & Tools from Disk
  if (normalizedAgent === 'agy' || normalizedAgent === 'gemini') {
    // Antigravity global skills
    const agySkillsDir = join(home, '.gemini', 'config', 'skills');
    scanSkillsDirectory(agySkillsDir, 'agy').forEach(add);

    // Antigravity plugin skills (e.g. plugins/flutter/skills, plugins/superpowers/skills)
    const pluginsDir = join(home, '.gemini', 'config', 'plugins');
    if (existsSync(pluginsDir)) {
      try {
        const plugins = readdirSync(pluginsDir, { withFileTypes: true });
        for (const p of plugins) {
          if (p.isDirectory()) {
            const pluginSkillsDir = join(pluginsDir, p.name, 'skills');
            scanSkillsDirectory(pluginSkillsDir, 'agy').forEach(add);
          }
        }
      } catch {}
    }

    // Workspace-level skills
    if (cwd) {
      scanSkillsDirectory(join(cwd, '.gemini', 'skills'), 'agy').forEach(add);
      scanSkillsDirectory(join(cwd, '.agents', 'skills'), 'agy').forEach(add);
    }
  } else if (normalizedAgent === 'claude') {
    // Claude custom skills / commands
    const claudeSkillsDir = join(home, '.claude', 'skills');
    scanSkillsDirectory(claudeSkillsDir, 'claude').forEach(add);

    const claudeCommandsDir = join(home, '.claude', 'commands');
    if (existsSync(claudeCommandsDir)) {
      try {
        const files = readdirSync(claudeCommandsDir);
        for (const file of files) {
          if (file.endsWith('.md')) {
            const name = file.replace(/\.md$/, '');
            add({
              name,
              label: name,
              description: `Claude command: /${name}`,
              category: 'skill',
              agent: 'claude',
              usage: `/${name}`,
            });
          }
        }
      } catch {}
    }

    if (cwd) {
      scanSkillsDirectory(join(cwd, '.claude', 'skills'), 'claude').forEach(add);
      const cwdCmds = join(cwd, '.claude', 'commands');
      if (existsSync(cwdCmds)) {
        try {
          const files = readdirSync(cwdCmds);
          for (const file of files) {
            if (file.endsWith('.md')) {
              const name = file.replace(/\.md$/, '');
              add({
                name,
                label: name,
                description: `Project command: /${name}`,
                category: 'skill',
                agent: 'claude',
                usage: `/${name}`,
              });
            }
          }
        } catch {}
      }
    }
  } else if (normalizedAgent === 'codex') {
    const codexSkillsDir = join(home, '.codex', 'skills');
    scanSkillsDirectory(codexSkillsDir, 'codex').forEach(add);
    if (cwd) scanSkillsDirectory(join(cwd, '.codex', 'skills'), 'codex').forEach(add);
  }

  // 3. Shared Vulgr Skills as complementary options
  for (const s of BUILTIN_SKILLS.slice(0, 8)) {
    const skillCmdName = s.id.replace(':', '-');
    add({
      name: skillCmdName,
      label: s.name,
      description: s.description,
      category: 'custom',
      agent: 'all',
      usage: `/${skillCmdName}`,
    });
  }

  return results;
}
