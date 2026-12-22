import { describe, it } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import {
  normalizeEndpointUrl,
  classifyModelCapabilities,
  fetchModelsFromEndpoint,
  getActiveCustomEndpoint,
} from '../engine/customEndpoints.js';
import { CustomEndpointAdapter } from '../adapters/customEndpoint.js';
import { ConfigManager, DEFAULT_CONFIG } from '../engine/configManager.js';

describe('Custom OpenAI Endpoints Suite', () => {
  describe('normalizeEndpointUrl', () => {
    it('normalizes localhost without protocol or /v1', () => {
      const res = normalizeEndpointUrl('localhost:11434');
      assert.strictEqual(res.baseUrl, 'http://localhost:11434/v1');
      assert.strictEqual(res.origin, 'http://localhost:11434');
    });

    it('normalizes standard http url without /v1', () => {
      const res = normalizeEndpointUrl('http://127.0.0.1:1234');
      assert.strictEqual(res.baseUrl, 'http://127.0.0.1:1234/v1');
      assert.strictEqual(res.origin, 'http://127.0.0.1:1234');
    });

    it('preserves existing /v1 and removes trailing slashes', () => {
      const res = normalizeEndpointUrl('https://api.openai.com/v1///');
      assert.strictEqual(res.baseUrl, 'https://api.openai.com/v1');
      assert.strictEqual(res.origin, 'https://api.openai.com');
    });

    it('handles empty string gracefully', () => {
      const res = normalizeEndpointUrl('');
      assert.strictEqual(res.baseUrl, '');
      assert.strictEqual(res.origin, '');
    });
  });

  describe('classifyModelCapabilities', () => {
    it('detects reasoning and thinking models', () => {
      const r1 = classifyModelCapabilities('deepseek-r1:14b');
      assert.strictEqual(r1.thinking, true);

      const qwq = classifyModelCapabilities('qwq-32b-preview');
      assert.strictEqual(qwq.thinking, true);

      const o1 = classifyModelCapabilities('o1-mini');
      assert.strictEqual(o1.thinking, true);
    });

    it('detects fast and lightweight models', () => {
      const flash = classifyModelCapabilities('gemini-2.5-flash');
      assert.strictEqual(flash.fast, true);

      const mini = classifyModelCapabilities('gpt-4o-mini');
      assert.strictEqual(mini.fast, true);

      const nano = classifyModelCapabilities('llama-3.2-1b-instruct');
      assert.strictEqual(nano.fast, true);
    });

    it('handles normal baseline models without badges', () => {
      const normal = classifyModelCapabilities('mistral:7b-instruct');
      assert.strictEqual(normal.thinking, false);
      assert.strictEqual(normal.fast, false);
    });
  });

  describe('getActiveCustomEndpoint', () => {
    it('returns the active endpoint when activeEndpointId matches', () => {
      const config = {
        ...DEFAULT_CONFIG,
        activeEndpointId: 'ep-2',
        customEndpoints: [
          { id: 'ep-1', name: 'Ollama', baseUrl: 'http://localhost:11434/v1', enabled: true },
          { id: 'ep-2', name: 'LM Studio', baseUrl: 'http://localhost:1234/v1', enabled: true },
        ],
      };
      const active = getActiveCustomEndpoint(config);
      assert.ok(active);
      assert.strictEqual(active.id, 'ep-2');
      assert.strictEqual(active.name, 'LM Studio');
    });

    it('falls back to the first enabled endpoint when activeEndpointId is missing', () => {
      const config = {
        ...DEFAULT_CONFIG,
        activeEndpointId: undefined,
        customEndpoints: [
          { id: 'ep-1', name: 'Disabled Server', baseUrl: 'http://localhost:9000/v1', enabled: false },
          { id: 'ep-2', name: 'Active Ollama', baseUrl: 'http://localhost:11434/v1', enabled: true },
        ],
      };
      const active = getActiveCustomEndpoint(config);
      assert.ok(active);
      assert.strictEqual(active.id, 'ep-2');
    });

    it('returns undefined if no custom endpoints are enabled', () => {
      const config = {
        ...DEFAULT_CONFIG,
        customEndpoints: [
          { id: 'ep-1', name: 'Off', baseUrl: 'http://localhost:11434/v1', enabled: false },
        ],
      };
      const active = getActiveCustomEndpoint(config);
      assert.strictEqual(active, undefined);
    });
  });

  describe('fetchModelsFromEndpoint with mock server', () => {
    it('successfully queries /models and parses standard OpenAI data format', async () => {
      const server = http.createServer((req, res) => {
        if (req.url === '/v1/models' || req.url === '/models') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              object: 'list',
              data: [
                { id: 'llama3.2:latest', object: 'model' },
                { id: 'deepseek-r1:14b', object: 'model' },
                { id: 'qwen2.5-coder:7b-fast', object: 'model' },
              ],
            })
          );
        } else {
          res.writeHead(404);
          res.end();
        }
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const port = (server.address() as any).port;
      const targetUrl = `http://127.0.0.1:${port}/v1`;

      try {
        const result = await fetchModelsFromEndpoint(targetUrl);
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.models.length, 3);

        const r1 = result.models.find((m) => m.id === 'deepseek-r1:14b');
        assert.ok(r1);
        assert.strictEqual(r1.thinking, true);
        assert.ok(r1.label.includes('🧠'));

        const fast = result.models.find((m) => m.id === 'qwen2.5-coder:7b-fast');
        assert.ok(fast);
        assert.strictEqual(fast.fast, true);
        assert.ok(fast.label.includes('⚡'));
      } finally {
        server.close();
      }
    });

    it('parses Ollama native { models: [{ name }] } payload format', async () => {
      const server = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            models: [
              { name: 'mistral:latest' },
              { name: 'phi4:latest' },
            ],
          })
        );
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const port = (server.address() as any).port;
      const targetUrl = `http://127.0.0.1:${port}`;

      try {
        const result = await fetchModelsFromEndpoint(targetUrl);
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.models.length, 2);
        assert.strictEqual(result.models[0].id, 'mistral:latest');
        assert.strictEqual(result.models[1].id, 'phi4:latest');
      } finally {
        server.close();
      }
    });

    it('returns error gracefully when endpoint is unreachable', async () => {
      // Intentionally pick an unused local port
      const result = await fetchModelsFromEndpoint('http://127.0.0.1:59999/v1', undefined, 1000);
      assert.strictEqual(result.ok, false);
      assert.strictEqual(result.models.length, 0);
      assert.ok(result.error);
    });
  });

  describe('CustomEndpointAdapter', () => {
    it('isAvailable returns false when no endpoint is configured', async () => {
      const adapter = new CustomEndpointAdapter();
      const available = await adapter.isAvailable();
      assert.strictEqual(available, false);
    });

    it('execute returns error if no endpoint is configured', async () => {
      const adapter = new CustomEndpointAdapter();
      const res = await adapter.execute('Hello world');
      assert.strictEqual(res.exitCode, 1);
      assert.ok(res.stderr.includes('endpoint'));
    });
  });
});
