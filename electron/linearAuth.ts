import { safeStorage } from 'electron';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { LinearClient, validLinearKey } from '../src/engine/linearClient.js';
import type { LinearStatus } from '../src/types/subchat.js';

interface StoredKey {
  key: string; // base64 of safeStorage ciphertext
  user: string;
}

/**
 * The Linear personal API key, kept in the OS keychain and never sent to the renderer.
 * Without keychain encryption the key lives in memory until the app quits.
 */
export class LinearAuth {
  private loaded = false;
  private key: string | null = null;
  private user = '';

  constructor(private readonly storePath: string) {}

  private load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (!existsSync(this.storePath)) return;
      const stored: StoredKey = JSON.parse(readFileSync(this.storePath, 'utf-8'));
      this.key = safeStorage.decryptString(Buffer.from(stored.key, 'base64'));
      this.user = stored.user || '';
    } catch {
      this.key = null;
    }
  }

  status(): LinearStatus {
    this.load();
    return this.key ? { connected: true, user: this.user } : { connected: false };
  }

  client(): LinearClient {
    this.load();
    if (!this.key) throw new Error('linear-not-connected');
    return new LinearClient(this.key);
  }

  /** Checks the key with Linear before keeping it. */
  async connect(key: unknown): Promise<LinearStatus> {
    if (!validLinearKey(key)) throw new Error('linear-invalid-key');
    const trimmed = key.trim();
    const user = await new LinearClient(trimmed).viewer();
    this.loaded = true;
    this.key = trimmed;
    this.user = user;
    if (safeStorage.isEncryptionAvailable()) {
      const stored: StoredKey = { key: safeStorage.encryptString(trimmed).toString('base64'), user };
      writeFileSync(this.storePath, JSON.stringify(stored), { mode: 0o600 });
    }
    return this.status();
  }

  disconnect(): LinearStatus {
    this.loaded = true;
    this.key = null;
    this.user = '';
    rmSync(this.storePath, { force: true });
    return this.status();
  }
}
