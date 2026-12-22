import { useCallback, useEffect, useRef, useState } from 'react';

type Transcribe = (audio: {
  data: ArrayBuffer;
  mimeType: string;
  language?: string;
}) => Promise<{ text?: string; error?: string }>;

/**
 * Records from the microphone and hands the clip to the main process for
 * transcription. Chromium's built-in SpeechRecognition has no backend inside
 * Electron, so we record locally and transcribe with Whisper instead.
 */
export function useDictation(opts: {
  transcribe?: Transcribe;
  language?: string;
  onText: (text: string) => void;
  onError: (message: string) => void;
}) {
  const [state, setState] = useState<'idle' | 'listening' | 'transcribing'>('idle');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const latest = useRef(opts);
  latest.current = opts;

  const release = () => {
    recorderRef.current?.stream.getTracks().forEach((t) => t.stop());
    recorderRef.current = null;
  };

  useEffect(
    () => () => {
      cancelledRef.current = true;
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      release();
    },
    []
  );

  const start = useCallback(async () => {
    const { transcribe, onError } = latest.current;
    if (!transcribe) {
      onError('Transcription is not available in this build.');
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      onError('Microphone access was denied.');
      return;
    }
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    chunksRef.current = [];
    cancelledRef.current = false;
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    rec.onstop = async () => {
      release();
      if (cancelledRef.current) {
        setState('idle');
        return;
      }
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
      if (blob.size === 0) {
        setState('idle');
        return;
      }
      setState('transcribing');
      try {
        const res = await latest.current.transcribe!({
          data: await blob.arrayBuffer(),
          mimeType: blob.type,
          language: latest.current.language,
        });
        if (cancelledRef.current) return;
        if (res.error) latest.current.onError(res.error);
        else if (res.text?.trim()) latest.current.onText(res.text.trim());
      } catch (err) {
        latest.current.onError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelledRef.current) setState('idle');
      }
    };
    recorderRef.current = rec;
    rec.start();
    setState('listening');
  }, []);

  /** Stops recording and transcribes what was said. */
  const stop = useCallback(() => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }, []);

  /** Stops recording and throws the clip away. */
  const cancel = useCallback(() => {
    cancelledRef.current = true;
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    else release();
    setState('idle');
  }, []);

  const toggle = useCallback(() => {
    if (state === 'listening') stop();
    else if (state === 'idle') void start();
  }, [state, start, stop]);

  return { state, toggle, stop, cancel };
}
