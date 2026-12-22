import { resolveAgentAlias, type ChatAgentId } from './agents.js';

const fileName = /^(?:Dockerfile(?:\.[\w-]+)?|Makefile|Gemfile|Rakefile|Procfile|Jenkinsfile|LICENSE|README|\.gitignore|[\p{L}\p{N}_.@+ -]+\.(?:png|jpe?g|webp|gif|svg|py|pyi|js|jsx|mjs|cjs|ts|tsx|json|jsonc|md|mdx|txt|ya?ml|toml|ini|cfg|conf|xml|csv|sql|sh|bash|zsh|fish|ps1|bat|cmd|rb|php|pl|lua|go|rs|java|kt|kts|c|cc|cpp|h|hpp|cs|swift|vue|svelte|css|scss|less|html|htm|log|lock|graphql|gql|proto))$/iu;

export function chatFilePath(value: string): string | null {
  const path = value.trim().replace(/(?::\d+(?::\d+)?|#L\d+(?:-L\d+)?)$/i, '');
  const withoutDrive = path.replace(/^[a-z]:[\\/]/i, '');
  if (!path || path.length > 1024 || /[\u0000-\u001f:<>"|?*]/.test(withoutDrive)) return null;
  const parts = path.split(/[\\/]/);
  if (parts.some((part) => part.toLowerCase() === '.git') || !fileName.test(parts.at(-1) ?? '')) return null;
  return path;
}

export type ChatReferenceKind = 'agent' | 'file' | 'command';
const agent = /^@([a-z][a-z0-9-]*)(?::[a-z0-9]+(?:-[a-z0-9]+)*)?$/i;
const command = /^\/[a-z][a-z0-9_.:-]*$/i;
const references = /\[([^\]\n]+)\]\((?:<([^>\n]+)>|([^\s()<>]+))\)|(?:https?:\/\/|www\.)[^\s<>]+|(?<![\p{L}\p{N}_@/\\])@[a-z][a-z0-9-]*(?::[a-z0-9]+(?:-[a-z0-9]+)*)?(?![\p{L}\p{N}_@/\\-]|[.:][\p{L}\p{N}])|(?<![\p{L}\p{N}_@/\\])(?:[a-z]:[\\/])?(?:\.{1,2}[\\/])*[-\p{L}\p{N}_.@+\\/]+(?::\d+(?::\d+)?|#L\d+(?:-L\d+)?)?|(?<!\S)\/[a-z][a-z0-9_.:-]*/giu;

export function chatReferenceAgent(value: string): ChatAgentId | undefined {
  const name = agent.exec(value)?.[1].toLowerCase();
  return name ? resolveAgentAlias(name) : undefined;
}

export function chatReferenceKind(value: string): ChatReferenceKind | null {
  if (chatReferenceAgent(value)) return 'agent';
  if (chatFilePath(value.replace(/^@/, ''))) return 'file';
  return command.test(value) ? 'command' : null;
}

export function splitChatReferences(text: string): Array<{ text: string; kind?: ChatReferenceKind; label?: string }> {
  const parts: Array<{ text: string; kind?: ChatReferenceKind; label?: string }> = [];
  let cursor = 0;
  for (const match of text.matchAll(references)) {
    const label = match[1];
    let value = match[0].replace(/\.+$/, '');
    let kind = chatReferenceKind(value);
    if (label !== undefined) {
      try { value = decodeURIComponent(match[2] ?? match[3]); } catch { continue; }
      kind = chatFilePath(value) ? 'file' : null;
    }
    if (!kind) continue;
    if (match.index > cursor) parts.push({ text: text.slice(cursor, match.index) });
    parts.push({ text: value, kind, ...(label === undefined ? {} : { label }) });
    cursor = match.index + (label === undefined ? value.length : match[0].length);
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return parts;
}
