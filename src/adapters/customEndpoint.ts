import OpenAI from 'openai';
import { chatImageUrl } from '../types/parallelSession.js';
import type {
  ICliAdapter,
  CliAdapterConfig,
  CliExecutionOptions,
  CliExecutionResult,
} from '../types/index.js';
import { ConfigManager, DEFAULT_CONFIG } from '../engine/configManager.js';
import { getActiveCustomEndpoint, getHostedAiAccess, normalizeEndpointUrl } from '../engine/customEndpoints.js';

export interface CustomEndpointAdapterConfig extends CliAdapterConfig {
  configManager?: ConfigManager;
}

export class CustomEndpointAdapter implements ICliAdapter {
  readonly name = 'custom';
  readonly binaryPath = 'openai-endpoint';

  private configManager?: ConfigManager;
  private readonly extraArgs: string[];
  private readonly defaultTimeoutMs: number;

  constructor(config: CustomEndpointAdapterConfig = {}) {
    this.configManager = config.configManager;
    this.extraArgs = config.extraArgs ?? [];
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? 300_000; // 5 mins
  }

  setConfigManager(cm: ConfigManager): void {
    this.configManager = cm;
  }

  async isAvailable(): Promise<boolean> {
    const cfg = this.configManager ? this.configManager.getConfig() : DEFAULT_CONFIG;
    const active = getActiveCustomEndpoint(cfg);
    return !!active;
  }

  async getVersion(): Promise<string | null> {
    const cfg = this.configManager ? this.configManager.getConfig() : DEFAULT_CONFIG;
    const active = getActiveCustomEndpoint(cfg);
    return active ? `OpenAI-Compatible Endpoint (${active.name || active.baseUrl})` : null;
  }

  async execute(prompt: string, options: CliExecutionOptions = {}): Promise<CliExecutionResult> {
    const startTime = Date.now();
    const cfg = this.configManager ? this.configManager.getConfig() : DEFAULT_CONFIG;
    const endpoint = getActiveCustomEndpoint(cfg);

    if (!endpoint) {
      const errMsg =
        'Aktif bir OpenAI endpoint\'i bulunamadı. Lütfen Ayarlar veya menüden bir endpoint ekleyin (örn: Ollama, LM Studio, vLLM).';
      options.onStderr?.(errMsg);
      return {
        exitCode: 1,
        stdout: '',
        stderr: errMsg,
        executionTimeMs: Date.now() - startTime,
        timedOut: false,
      };
    }

    // Resolve model name from extraArgs (--model <id>) or fallback
    let model = 'default';
    const mIdx = this.extraArgs.indexOf('--model');
    if (mIdx >= 0 && this.extraArgs[mIdx + 1]) {
      model = this.extraArgs[mIdx + 1];
    }

    if (model === 'default') {
      if (endpoint.models && endpoint.models.length > 0) {
        model = endpoint.models[0];
      } else {
        model = 'gpt-4o'; // safe default
      }
    }

    // Vulgr AI credits: address and sign-in come from the app, not from the saved endpoint.
    const hosted = endpoint.hosted ? await getHostedAiAccess() : null;
    if (endpoint.hosted && !hosted) {
      const errMsg = 'Vulgr AI credits need you to be signed in with GitHub.';
      options.onStderr?.(errMsg);
      return { exitCode: 1, stdout: '', stderr: errMsg, executionTimeMs: Date.now() - startTime, timedOut: false };
    }
    const { baseUrl } = normalizeEndpointUrl(hosted ? hosted.baseUrl : endpoint.baseUrl);
    const apiKey = hosted ? hosted.token : endpoint.apiKey && endpoint.apiKey.trim() ? endpoint.apiKey.trim() : 'dummy-key';

    const client = new OpenAI({
      baseURL: baseUrl,
      apiKey,
      dangerouslyAllowBrowser: false,
    });

    const systemPrompt = `You are a helpful and expert AI coding assistant integrated into the Vulgr terminal.
Provide clear, robust, and concise solutions. Write production-ready code with minimal unnecessary explanations.
When providing code, preserve project conventions and maintain type safety.`;

    let accumulatedStdout = '';
    let timedOut = false;
    let inputTokens = Math.max(1, Math.round(prompt.length / 4));
    let outputTokens = 0;
    let measuredUsage = false;
    let cacheReadTokens: number | undefined;

    const timeout = options.timeoutMs ?? this.defaultTimeoutMs;
    const timeoutHandle =
      timeout > 0 && timeout !== Infinity
        ? setTimeout(() => {
            timedOut = true;
          }, timeout)
        : null;

    try {
      const stream = await client.chat.completions.create(
        {
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: options.chatImages?.length ? [
              { type: 'text', text: prompt },
              ...options.chatImages.map((image) => ({ type: 'image_url' as const, image_url: { url: chatImageUrl(image) } })),
            ] : prompt },
          ],
          stream: true,
          stream_options: { include_usage: true },
        },
        {
          signal: options.signal,
        }
      );

      for await (const chunk of stream) {
        if (timedOut || options.signal?.aborted) {
          break;
        }

        const delta = chunk.choices[0]?.delta as any;

        // Support DeepSeek R1 and reasoning models outputting reasoning_content
        if (delta?.reasoning_content) {
          options.onStdout?.(`<think>${delta.reasoning_content}</think>`);
        }

        if (delta?.content) {
          options.onStdout?.(delta.content);
          accumulatedStdout += delta.content;
        }

        if (chunk.usage) {
          measuredUsage = typeof chunk.usage.prompt_tokens === 'number';
          inputTokens = chunk.usage.prompt_tokens ?? inputTokens;
          outputTokens = chunk.usage.completion_tokens ?? outputTokens;
          cacheReadTokens = chunk.usage.prompt_tokens_details?.cached_tokens;
        }
      }

      if (timeoutHandle) clearTimeout(timeoutHandle);

      if (outputTokens === 0 && accumulatedStdout.length > 0) {
        outputTokens = Math.max(1, Math.round(accumulatedStdout.length / 4));
      }

      return {
        exitCode: timedOut ? 124 : 0,
        stdout: accumulatedStdout,
        stderr: '',
        executionTimeMs: Date.now() - startTime,
        timedOut,
        usage: {
          inputTokens,
          outputTokens,
          cacheReadTokens,
          totalTokens: inputTokens + outputTokens,
        },
        usageEstimated: !measuredUsage,
      };
    } catch (err: any) {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      const isAbort = err.name === 'AbortError' || options.signal?.aborted;
      const errorMsg = isAbort
        ? 'İstek kullanıcı tarafından durduruldu.'
        : `Endpoint hatası (${baseUrl}): ${err?.message || String(err)}`;

      if (!isAbort) {
        options.onStderr?.(errorMsg);
      }

      return {
        exitCode: isAbort ? 130 : 1,
        stdout: accumulatedStdout,
        stderr: errorMsg,
        executionTimeMs: Date.now() - startTime,
        timedOut,
        error: isAbort ? undefined : err,
      };
    }
  }
}
