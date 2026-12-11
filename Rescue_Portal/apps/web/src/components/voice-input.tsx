'use client';

import { AlertCircle, Loader2, Mic, MicOff, Square } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { cn } from '@/lib/utils';

interface VoiceInputProps {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  rows?: number;
  required?: boolean;
  language?: string;
  hint?: string;
  variant?: 'default' | 'chatgpt';
  footerLeft?: ReactNode;
  footerRight?: ReactNode;
  onSubmitShortcut?: () => void;
  onCaptureComplete?: (value: string) => void;
  onListeningChange?: (listening: boolean) => void;
}

type VoiceState = 'idle' | 'recording' | 'finalizing';

interface TranscriptionResponse {
  text: string;
  model: string;
}

const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];
const LIVE_CHUNK_MS = 3000;

function isTrustedVoiceOrigin(): boolean {
  return (
    window.isSecureContext ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
  );
}

function supportedRecorder(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

function appendTranscript(base: string, transcript: string): string {
  const addition = transcript.trim();
  if (!addition) return base;
  if (!base.trim()) return addition;
  return /\s$/.test(base) ? `${base}${addition}` : `${base} ${addition}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Unable to read the audio recording'));
        return;
      }
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Unable to read the audio recording'));
    reader.readAsDataURL(blob);
  });
}

function readableError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Voice transcription failed. Please type the patient details manually.';
}

export function VoiceInput({
  value,
  onChange,
  label,
  placeholder,
  rows = 4,
  required,
  language = 'en-US',
  hint,
  variant = 'default',
  footerLeft,
  footerRight,
  onSubmitShortcut,
  onCaptureComplete,
  onListeningChange,
}: VoiceInputProps) {
  const inputId = useId();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [secureContext, setSecureContext] = useState<boolean | null>(null);
  const [state, setState] = useState<VoiceState>('idle');
  const [error, setError] = useState('');
  const [lastModel, setLastModel] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const queueRef = useRef<Blob[]>([]);
  const valueRef = useRef(value);
  const activeRef = useRef(false);
  const processingRef = useRef(false);
  const sessionRef = useRef(0);
  const sessionBaseRef = useRef(value);

  const status = useMemo(() => {
    if (error) return error;
    if (supported === false) return 'Voice input needs a browser with MediaRecorder. Chrome, Edge and Firefox work; you can type manually.';
    if (secureContext === false) return 'Voice input requires HTTPS or localhost. Open this app on localhost/HTTPS or type manually.';
    if (state === 'recording') return 'Listening… keep speaking until you finish. Speak clearly and a little louder so every word is captured.';
    if (state === 'finalizing') return 'Checking the whole recording with Groq Whisper for the most accurate transcript…';
    if (lastModel) return `Final transcript checked with ${lastModel}. Review it before submitting.`;
    return 'Voice writes as you speak, then re-checks the full recording with Groq Whisper for maximum accuracy. Review it before submitting.';
  }, [error, lastModel, secureContext, state, supported]);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    setSupported(supportedRecorder());
    setSecureContext(isTrustedVoiceOrigin());
    if (navigator.permissions?.query) {
      try {
        navigator.permissions
          .query({ name: 'microphone' as PermissionName })
          .then((permission) => {
            if (permission.state === 'denied') {
              setError((current) => current || 'Microphone access is blocked in this browser. Allow it in site settings or type manually.');
            }
          })
          .catch(() => undefined);
      } catch {
        setError((current) => current || 'Microphone access is blocked in this browser. Allow it in site settings or type manually.');
      }
    }
    return () => {
      sessionRef.current += 1;
      activeRef.current = false;
      try {
        recorderRef.current?.stop();
      } catch {
        streamRef.current?.getTracks().forEach((track) => track.stop());
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      recorderRef.current = null;
      streamRef.current = null;
      queueRef.current = [];
    };
  }, []);

  useEffect(() => {
    onListeningChange?.(state !== 'idle');
  }, [onListeningChange, state]);

  useEffect(() => {
    if (state === 'recording') {
      toast('Keep speaking — we are writing everything until you stop. Please speak clearly and a bit louder.', {
        id: toastId,
        duration: Infinity,
      });
    } else {
      toast.dismiss(toastId);
    }
    return () => {
      toast.dismiss(toastId);
    };
  }, [state, toastId]);

  const transcribeBlob = useCallback(async (blob: Blob, mimeType: string) => {
    const audioBase64 = await blobToBase64(blob);
    return api<TranscriptionResponse>('/speech/transcribe', {
      method: 'POST',
      body: JSON.stringify({ audioBase64, mimeType, language }),
    });
  }, [language]);

  const processQueue = useCallback(async (session: number, mimeType: string) => {
    if (processingRef.current) return;
    processingRef.current = true;
    try {
      while (queueRef.current.length > 0 && activeRef.current && sessionRef.current === session) {
        const blob = queueRef.current.shift();
        if (!blob) break;
        try {
          const result = await transcribeBlob(blob, mimeType);
          if (sessionRef.current !== session) break;
          const next = appendTranscript(valueRef.current, result.text);
          valueRef.current = next;
          onChange(next);
          setLastModel(result.model);
          setError('');
        } catch {
          setError('Live transcript is catching up; the final transcript will correct it when you stop.');
        }
      }
    } finally {
      processingRef.current = false;
    }
  }, [onChange, transcribeBlob]);

  const finish = useCallback(async (session: number, stream: MediaStream) => {
    activeRef.current = false;
    setState('finalizing');
    stream.getTracks().forEach((track) => track.stop());
    const recorder = recorderRef.current;
    const mimeType = recorder?.mimeType || pickMimeType() || 'audio/webm';
    const blob = new Blob(chunksRef.current, { type: mimeType });
    chunksRef.current = [];
    queueRef.current = [];
    recorderRef.current = null;
    streamRef.current = null;

    if (!blob.size) {
      setState('idle');
      setError('No audio was captured. Please try again or type the patient details manually.');
      return;
    }

    try {
      const result = await transcribeBlob(blob, mimeType);
      if (sessionRef.current !== session) return;
      const next = appendTranscript(sessionBaseRef.current, result.text);
      valueRef.current = next;
      onChange(next);
      setLastModel(result.model);
      onCaptureComplete?.(next.trim());
    } catch (transcriptionError) {
      if (sessionRef.current === session) setError(readableError(transcriptionError));
    } finally {
      if (sessionRef.current === session) setState('idle');
    }
  }, [onCaptureComplete, onChange, transcribeBlob]);

  const start = useCallback(async () => {
    if (!supportedRecorder()) {
      setSupported(false);
      return;
    }
    if (!isTrustedVoiceOrigin()) {
      setError('Voice input requires HTTPS or localhost. Please type manually.');
      return;
    }

    setError('');
    setLastModel('');
    sessionRef.current += 1;
    const session = sessionRef.current;
    activeRef.current = true;
    sessionBaseRef.current = valueRef.current;
    chunksRef.current = [];
    queueRef.current = [];

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      if (sessionRef.current !== session) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 128_000,
      });
      recorderRef.current = recorder;
      streamRef.current = stream;
      recorder.ondataavailable = (event) => {
        if (event.data.size <= 0) return;
        chunksRef.current.push(event.data);
        if (activeRef.current && sessionRef.current === session) {
          queueRef.current.push(event.data);
          void processQueue(session, recorder.mimeType || mimeType || 'audio/webm');
        }
      };
      recorder.onstop = () => {
        if (sessionRef.current === session) void finish(session, stream);
      };
      recorder.start(LIVE_CHUNK_MS);
      setState('recording');
    } catch {
      activeRef.current = false;
      setState('idle');
      setError('Microphone access failed. Allow microphone permission or type manually.');
    }
  }, [finish, processQueue]);

  const stop = useCallback(() => {
    setState('finalizing');
    try {
      recorderRef.current?.stop();
    } catch {
      sessionRef.current += 1;
      activeRef.current = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      recorderRef.current = null;
      setState('idle');
      setError('Voice recording stopped unexpectedly. Please try again.');
    }
  }, []);

  const busy = state !== 'idle';

  useEffect(() => {
    if (variant !== 'chatgpt') return;
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 84), 280)}px`;
  }, [value, variant]);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (variant !== 'chatgpt' || !onSubmitShortcut) return;
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      onSubmitShortcut();
    }
  }

  if (variant === 'chatgpt') {
    const showStatus = Boolean(error || supported === false || secureContext === false || busy || lastModel);
    return (
      <div>
        <div
          className={cn(
            'rounded-[26px] border bg-white px-4 pt-3.5 pb-3 shadow-[0_4px_24px_rgba(15,23,42,0.06)] transition-all',
            busy
              ? 'border-red-300 ring-4 ring-red-500/10'
              : 'border-slate-200/90 focus-within:border-slate-300 focus-within:shadow-[0_8px_30px_rgba(15,23,42,0.09)]',
          )}
        >
          <label htmlFor={inputId} className="sr-only">
            {label}
          </label>
          <textarea
            ref={textareaRef}
            id={inputId}
            rows={rows}
            required={required}
            value={value}
            readOnly={busy}
            placeholder={placeholder}
            onKeyDown={handleKeyDown}
            onChange={(event) => onChange(event.target.value)}
            className="w-full resize-none border-0 bg-transparent px-1 text-[15px] leading-relaxed text-slate-900 outline-none placeholder:text-slate-400 disabled:opacity-60"
          />
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex min-w-0 items-center gap-2">{footerLeft}</div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => (state === 'recording' ? stop() : void start())}
                disabled={supported !== true || secureContext !== true || state === 'finalizing'}
                title={
                  state === 'finalizing'
                    ? 'Finalizing transcript…'
                    : state === 'recording'
                      ? 'Stop voice input'
                      : 'Dictate with voice'
                }
                aria-pressed={state === 'recording'}
                aria-label={state === 'recording' ? `Stop voice input for ${label}` : `Start voice input for ${label}`}
                className={cn(
                  'inline-flex h-9 items-center justify-center rounded-full transition-all disabled:cursor-not-allowed disabled:opacity-45',
                  state === 'recording'
                    ? 'gap-1.5 bg-red-600 px-3 text-xs font-semibold text-white shadow-sm hover:bg-red-700'
                    : state === 'finalizing'
                      ? 'w-9 bg-slate-100 text-slate-600'
                      : 'w-9 text-slate-500 hover:bg-slate-100 hover:text-slate-900',
                )}
              >
                {state === 'finalizing' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : state === 'recording' ? (
                  <>
                    <Square className="h-3 w-3 fill-current" />
                    <span>Stop</span>
                  </>
                ) : (
                  <Mic className="h-[18px] w-[18px]" />
                )}
              </button>
              {footerRight}
            </div>
          </div>
        </div>

        {showStatus ? (
          <div
            aria-live="polite"
            className={cn(
              'mt-2.5 flex items-center justify-center gap-2 text-xs',
              error ? 'text-amber-700' : busy ? 'text-red-600 font-medium' : 'text-emerald-700',
            )}
          >
            {error || supported === false || secureContext === false ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            ) : busy ? (
              <span className="inline-block h-2 w-2 shrink-0 animate-pulse rounded-full bg-red-500" />
            ) : null}
            <span>{status}</span>
          </div>
        ) : null}
        <p className="sr-only">Voice language: {language}. Additional languages can be configured.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <label htmlFor={inputId} className="text-xs font-semibold uppercase tracking-wide text-slate-600">
          {label}
          {required ? <span className="ml-0.5 text-red-600">*</span> : null}
        </label>
        <button
          type="button"
          onClick={() => (state === 'recording' ? stop() : void start())}
          disabled={supported !== true || secureContext !== true || state === 'finalizing'}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
            state === 'recording'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-slate-200 bg-white text-slate-700 hover:border-primary hover:text-primary',
          )}
          aria-pressed={state === 'recording'}
          aria-label={state === 'recording' ? `Stop voice input for ${label}` : `Start voice input for ${label}`}
        >
          {state === 'finalizing' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : state === 'recording' ? (
            <MicOff className="h-3.5 w-3.5" />
          ) : (
            <Mic className="h-3.5 w-3.5" />
          )}
          {state === 'finalizing' ? 'Finalizing' : state === 'recording' ? 'Stop' : 'Voice'}
        </button>
      </div>
      <textarea
        id={inputId}
        className="input-base min-h-[96px] py-2"
        rows={rows}
        required={required}
        value={value}
        readOnly={busy}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
      <div
        aria-live="polite"
        className={cn('mt-1.5 flex items-start gap-1.5 text-[11px]', error ? 'text-amber-700' : 'text-muted-foreground')}
      >
        {error || supported === false || secureContext === false ? (
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        ) : busy ? (
          <span className="mt-1 inline-block h-2 w-2 shrink-0 animate-pulse rounded-full bg-red-500" />
        ) : null}
        <p>{status}</p>
      </div>
      {hint ? <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p> : null}
      <p className="sr-only">Voice language: {language}. Additional languages can be configured.</p>
    </div>
  );
}
