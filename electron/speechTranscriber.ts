import OpenAI, { toFile } from 'openai';

export interface TranscribeRequest {
  data: ArrayBuffer | Uint8Array;
  mimeType?: string;
  language?: string;
}

/** Whisper backends we can reach with a key from the environment, in order of preference. */
function resolveBackend(): { client: OpenAI; model: string } | null {
  if (process.env.OPENAI_API_KEY) {
    return { client: new OpenAI({ apiKey: process.env.OPENAI_API_KEY }), model: 'whisper-1' };
  }
  if (process.env.GROQ_API_KEY) {
    return {
      client: new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: 'https://api.groq.com/openai/v1' }),
      model: 'whisper-large-v3-turbo',
    };
  }
  return null;
}

/** Turns a recorded clip from the chat composer's mic button into text. */
export async function transcribeSpeech(req: TranscribeRequest): Promise<{ text?: string; error?: string }> {
  const backend = resolveBackend();
  if (!backend) {
    return { error: 'Set OPENAI_API_KEY or GROQ_API_KEY (e.g. in .env) to use voice input.' };
  }
  const bytes = req.data instanceof Uint8Array ? req.data : new Uint8Array(req.data);
  if (bytes.byteLength === 0) return { text: '' };
  const ext = req.mimeType?.includes('mp4') ? 'mp4' : req.mimeType?.includes('ogg') ? 'ogg' : 'webm';
  try {
    const file = await toFile(Buffer.from(bytes), `speech.${ext}`, { type: req.mimeType || 'audio/webm' });
    const res = await backend.client.audio.transcriptions.create({
      file,
      model: backend.model,
      language: req.language || undefined,
    });
    return { text: res.text ?? '' };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
