import type {
  ThreadType,
  ThreadStatus,
  ThreadItem,
  ThreadRunContext,
  ThreadLifecycleEvent,
} from './types.js';
import type { TeamChatEvent } from '../teamChat.js';

export abstract class AgentThread<TResult = unknown> {
  readonly id: string;
  readonly type: ThreadType;
  readonly title: string;
  protected status: ThreadStatus = 'pending';
  protected items: ThreadItem[] = [];
  protected aborted = false;

  constructor(options: { id?: string; type: ThreadType; title: string }) {
    this.type = options.type;
    this.title = options.title;
    this.id = options.id || `thread-${this.type}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  getStatus(): ThreadStatus {
    return this.status;
  }

  getItems(): ThreadItem[] {
    return [...this.items];
  }

  abort(): void {
    this.aborted = true;
    this.status = 'aborted';
  }

  protected recordItem(item: Omit<ThreadItem, 'id' | 'threadId' | 'timestamp'>): ThreadItem {
    const fullItem: ThreadItem = {
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      threadId: this.id,
      timestamp: new Date().toISOString(),
      ...item,
    };
    this.items.push(fullItem);
    return fullItem;
  }

  abstract run(context: ThreadRunContext): Promise<TResult>;
}
