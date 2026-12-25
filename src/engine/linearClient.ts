import type { LinearIssue } from '../types/subchat.js';
import { description, labelColor, safeGitHubContext } from './githubRepository.js';

const API = 'https://api.linear.app/graphql';
const PAGE_SIZE = 25;
/** How much of an issue's description comes with the list. */
const BODY_CHARS = 20_000;

/** Linear issue identifiers look like ENG-123. */
export function validLinearIdentifier(identifier: unknown): identifier is string {
  return typeof identifier === 'string' && /^[A-Z][A-Z0-9_]{0,9}-\d{1,7}$/.test(identifier);
}

/** Personal API keys from Linear's security settings start with lin_api_. */
export function validLinearKey(key: unknown): key is string {
  return typeof key === 'string' && /^lin_api_[A-Za-z0-9]{20,100}$/.test(key.trim());
}

interface RemoteIssue {
  identifier: string;
  title: string;
  url: string;
  updatedAt: string;
  createdAt?: string;
  description?: string | null;
  priority?: number;
  state?: { name: string; type?: string; color?: string; position?: number } | null;
  team?: { key: string } | null;
  project?: { name: string } | null;
  labels?: { nodes: Array<{ name: string; color?: string }> };
  comments?: { nodes: Array<{ body: string; user?: { name: string } | null }> };
}

function mapIssue(row: RemoteIssue): LinearIssue {
  return {
    identifier: row.identifier, title: row.title,
    state: row.state?.name || '', stateType: row.state?.type || '', stateColor: labelColor(row.state?.color), statePosition: row.state?.position ?? 0,
    team: row.team?.key || '', priority: row.priority ?? 0, project: row.project?.name,
    labels: (row.labels?.nodes ?? []).map(({ name, color }) => ({ name, color: labelColor(color) })),
    ...description(row.description, BODY_CHARS), createdAt: row.createdAt ?? row.updatedAt, updatedAt: row.updatedAt, url: row.url,
  };
}

export class LinearClient {
  constructor(private readonly key: string, private readonly fetchImpl: typeof fetch = fetch) {}

  private async query<T>(query: string, variables: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
    const timeout = AbortSignal.timeout(12_000);
    const response = await this.fetchImpl(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: this.key, 'User-Agent': 'Vulgr' },
      body: JSON.stringify({ query, variables }),
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    }).catch(() => { throw new Error('linear-network'); });
    const body = await response.json().catch(() => null) as { data?: T; errors?: Array<{ extensions?: { code?: string } }> } | null;
    const code = body?.errors?.[0]?.extensions?.code;
    if (response.status === 401 || code === 'AUTHENTICATION_ERROR') throw new Error('linear-auth');
    if (response.status === 429 || code === 'RATELIMITED') throw new Error('linear-rate-limited');
    if (!response.ok || !body?.data || body.errors?.length) throw new Error('linear-request-failed');
    return body.data;
  }

  /** Name of the key's owner: checks the key works. */
  async viewer(): Promise<string> {
    const data = await this.query<{ viewer: { name: string } }>('query { viewer { name } }');
    return data.viewer.name;
  }

  /** Open issues assigned to the key's owner, most recently updated first. */
  async assignedIssues(): Promise<LinearIssue[]> {
    const data = await this.query<{ viewer: { assignedIssues: { nodes: RemoteIssue[] } } }>(`query {
      viewer {
        assignedIssues(first: ${PAGE_SIZE}, orderBy: updatedAt, filter: { state: { type: { nin: ["completed", "canceled"] } } }) {
          nodes {
            identifier title url createdAt updatedAt description priority
            state { name type color position } team { key } project { name }
            labels(first: 6) { nodes { name color } }
          }
        }
      }
    }`);
    return data.viewer.assignedIssues.nodes.map(mapIssue);
  }

  /** An issue's text, labels and discussion, cleaned for an agent prompt. */
  async task(identifier: string, signal: AbortSignal): Promise<{ context: string }> {
    if (!validLinearIdentifier(identifier)) throw new Error('invalid-linear-issue');
    const data = await this.query<{ issue: RemoteIssue | null }>(`query Issue($id: String!) {
      issue(id: $id) {
        identifier title url updatedAt description state { name } team { key }
        labels(first: 20) { nodes { name } }
        comments(first: 30) { nodes { body user { name } } }
      }
    }`, { id: identifier }, signal).catch((error: Error) => {
      if (error.message === 'linear-request-failed') throw new Error('invalid-linear-issue');
      throw error;
    });
    const issue = data.issue;
    if (!issue || issue.identifier !== identifier) throw new Error('invalid-linear-issue');
    const labels = issue.labels?.nodes.map((label) => label.name) ?? [];
    return {
      context: safeGitHubContext([
        'Linear issue ' + issue.identifier + ' · ' + issue.title,
        issue.url,
        'State: ' + (issue.state?.name || 'unknown') + (labels.length ? ' · Labels: ' + labels.join(', ') : ''),
        (issue.description || '').slice(0, 8000),
        ...(issue.comments?.nodes ?? []).map((comment) =>
          'Comment by ' + (comment.user?.name || 'unknown') + ':\n' + comment.body.slice(0, 1200)),
      ].filter(Boolean).join('\n\n')).slice(0, 14_000),
    };
  }
}
