export const AGENT_CATALOG = {
  claude: { label: 'Claude Code', cliName: 'Claude Code', vendor: 'Anthropic', aliases: ['claudecode'] },
  codex: { label: 'Codex', cliName: 'Codex CLI', vendor: 'OpenAI', aliases: [] },
  agy: { label: 'Antigravity', cliName: 'Antigravity CLI', vendor: 'Google', aliases: ['antigravity'] },
  cursor: { label: 'Cursor', cliName: 'Cursor Agent', vendor: 'Cursor', aliases: [] },
  opencode: { label: 'OpenCode', cliName: 'OpenCode', vendor: 'SST', aliases: [] },
  gemini: { label: 'Gemini CLI', cliName: 'Gemini CLI', vendor: 'Google', aliases: [] },
  custom: { label: 'OpenAI Endpoint', aliases: ['openai', 'endpoint', 'local'] },
} as const;

export type ChatAgentId = keyof typeof AGENT_CATALOG;
export type CliAgentId = Exclude<ChatAgentId, 'custom'>;

export const CHAT_AGENT_IDS = Object.keys(AGENT_CATALOG) as ChatAgentId[];
export const CLI_AGENT_IDS = CHAT_AGENT_IDS.filter((id): id is CliAgentId => id !== 'custom');

export function agentLabel(id: string): string {
  if (id === 'mock') return 'Mock';
  return Object.hasOwn(AGENT_CATALOG, id) ? AGENT_CATALOG[id as ChatAgentId].label : id;
}

const aliases = new Map<string, ChatAgentId>();
for (const id of CHAT_AGENT_IDS) {
  aliases.set(id, id);
  for (const alias of AGENT_CATALOG[id].aliases) aliases.set(alias, id);
}

export function resolveAgentAlias(name: string): ChatAgentId | undefined {
  return aliases.get(name.toLowerCase());
}

/** Repeated mentions at the start request extra seats. Inline mentions count once. */
export function extractMentionedAgents(prompt: string, allowedAgents?: readonly ChatAgentId[]) {
  const known = (name: string) => {
    const id = resolveAgentAlias(name);
    return id && (!allowedAgents || allowedAgents.includes(id)) ? id : undefined;
  };
  const leading: ChatAgentId[] = [];
  let rest = prompt;
  for (;;) {
    const match = rest.match(/^\s*@([a-zA-Z0-9_-]+)(?:\s*[:,&+]|\s+(?:ve|and|ile)\b)?\s*/i);
    const id = match && known(match[1]);
    if (!id) break;
    leading.push(id);
    rest = rest.slice(match[0].length);
  }
  const agents = [...leading];
  for (const match of rest.matchAll(/(?:^|\s)@([a-zA-Z0-9_-]+)/g)) {
    const id = known(match[1]);
    if (id && !agents.includes(id)) agents.push(id);
  }
  return { agents, leading, cleanPrompt: leading.length ? rest.trim() || prompt : prompt };
}
