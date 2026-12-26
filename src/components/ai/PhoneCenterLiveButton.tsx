'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Mic, MicOff, PhoneOff, Sparkles, Volume2, Loader2, X } from 'lucide-react';
import { GoogleGenAI, InteractionWebRTCTransport } from '@google/genai';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabaseClient';

type CallStatus = 'idle' | 'connecting' | 'listening' | 'speaking' | 'error';

type TranscriptLine = {
  id: string;
  source: 'user' | 'model';
  text: string;
};

export function PhoneCenterLiveButton() {
  const { usuario } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [status, setStatus] = useState<CallStatus>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptLine[]>([]);

  const sessionRef = useRef<any>(null);
  const transportRef = useRef<any>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const activeRef = useRef(false);

  const cleanupCall = useCallback(() => {
    activeRef.current = false;

    try {
      sessionRef.current?.close?.();
      sessionRef.current?.detach?.();
    } catch {
      // ignora erro ao fechar sessão
    }
    sessionRef.current = null;

    try {
      transportRef.current?.close?.();
    } catch {
      // ignora erro ao fechar transporte
    }
    transportRef.current = null;

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }

    setIsMuted(false);
  }, []);

  useEffect(() => {
    return () => {
      cleanupCall();
    };
  }, [cleanupCall]);

  const executeTool = useCallback(async (name: string, args: Record<string, any>) => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 12_000);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;

      const res = await fetch('/api/ai/live/tool', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ name, args }),
        signal: controller.signal,
      });

      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data?.error || 'Erro ao executar ferramenta.' };
      }
      return data;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { ok: false, error: `Tempo esgotado ao consultar ${name}.` };
      }
      return { ok: false, error: err?.message || 'Erro de rede ao executar ferramenta.' };
    } finally {
      window.clearTimeout(timeoutId);
    }
  }, []);

  const startCall = useCallback(async () => {
    if (status === 'connecting' || status === 'listening' || status === 'speaking') {
      return;
    }

    setIsOpen(true);
    setStatus('connecting');
    setErrorMsg(null);
    setTranscripts([]);
    activeRef.current = true;

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;

      const sessionRes = await fetch('/api/ai/live/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });

      const sessionJson = await sessionRes.json();
      if (!sessionRes.ok || !sessionJson.interactionId || !sessionJson.authToken) {
        throw new Error(sessionJson?.error || 'Não foi possível iniciar a sessão de voz.');
      }

      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = mediaStream;

      if (!audioElementRef.current) {
        const audioEl = new Audio();
        audioEl.autoplay = true;
        audioElementRef.current = audioEl;
      }

      const clientAi = new GoogleGenAI({
        apiKey: sessionJson.authToken,
        apiVersion: 'v1beta',
      });

      const transport = new (InteractionWebRTCTransport as any)({
        mediaStream,
        audioElement: audioElementRef.current,
      });
      transportRef.current = transport;

      const session = await (clientAi as any).interactions.connect(
        sessionJson.interactionId,
        { transport, api_version: 'v1beta' },
        { timeout_ms: 30_000 },
      );
      sessionRef.current = session;
      setStatus('listening');

      for await (const event of session.receive()) {
        if (!activeRef.current) break;

        const eventType = event?.event_type || event?.type;

        if (eventType === 'output.transcript.start' || eventType === 'output.transcript.delta') {
          const transcriptId = String(event.transcript_id || 'default');
          const source: 'user' | 'model' = event.source === 'user' ? 'user' : 'model';
          const text = String(event.text || '');

          if (source === 'model') {
            setStatus('speaking');
          } else {
            setStatus('listening');
          }

          if (text) {
            setTranscripts((prev) => {
              const idx = prev.findIndex((t) => t.id === transcriptId);
              if (idx >= 0) {
                const updated = [...prev];
                updated[idx] = {
                  ...updated[idx],
                  text:
                    eventType === 'output.transcript.delta'
                      ? updated[idx].text + text
                      : text,
                };
                return updated;
              }
              return [...prev.slice(-15), { id: transcriptId, source, text }];
            });
          }
        } else if (eventType === 'output.transcript.stop') {
          setStatus('listening');
        } else if (eventType === 'function_call' || eventType === 'tool_call') {
          const callId = event.call_id || event.id;
          const fnName = event.name || event.function_call?.name;
          const fnArgs = event.arguments || event.args || event.function_call?.arguments || {};

          if (fnName) {
            const toolResult = await executeTool(fnName, fnArgs);
            await session.send({
              event_type: 'function_result',
              call_id: callId,
              name: fnName,
              is_error: toolResult?.ok === false,
              result: toolResult,
            });
          }
        } else if (eventType === 'interaction.requires_reconnection') {
          session.detach?.();
          const reconnected = await (clientAi as any).interactions.connect(
            sessionJson.interactionId,
            { transport, api_version: 'v1beta' },
          );
          sessionRef.current = reconnected;
        }
      }
    } catch (err: any) {
      if (activeRef.current) {
        console.error('[PhoneCenterLiveButton] Erro na chamada:', err);
        setErrorMsg(err?.message || 'Falha na conexão com a IA.');
        setStatus('error');
      }
      cleanupCall();
    }
  }, [status, cleanupCall, executeTool]);

  const toggleMute = useCallback(() => {
    if (!mediaStreamRef.current) return;
    const nextMuted = !isMuted;
    mediaStreamRef.current.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setIsMuted(nextMuted);
  }, [isMuted]);

  const endCall = useCallback(() => {
    cleanupCall();
    setStatus('idle');
    setIsOpen(false);
  }, [cleanupCall]);

  if (!usuario) return null;

  const statusLabel =
    status === 'connecting'
      ? 'Conectando...'
      : status === 'listening'
      ? 'Ouvindo você...'
      : status === 'speaking'
      ? 'IA falando...'
      : status === 'error'
      ? 'Erro na chamada'
      : 'Pronta para conversar';

  return (
    <>
      {isOpen && (
        <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+140px)] left-4 right-4 sm:left-auto sm:right-5 sm:w-80 md:bottom-[132px] z-[999] max-w-[calc(100vw-2rem)] rounded-2xl border border-white/15 bg-slate-900/95 backdrop-blur-2xl shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" />
              <div>
                <p className="text-sm font-semibold leading-none">IA PhoneCenter</p>
                <p className="text-[11px] text-violet-100 mt-0.5">{statusLabel}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={endCall}
              className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white transition"
              title="Fechar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="p-4 space-y-3">
            <div className="flex items-center justify-center py-2">
              <div
                className={`flex h-14 w-14 items-center justify-center rounded-full transition-all ${
                  status === 'speaking'
                    ? 'bg-violet-100 text-violet-600 ring-4 ring-violet-400/40 animate-pulse dark:bg-violet-950 dark:text-violet-300'
                    : status === 'listening'
                    ? 'bg-emerald-100 text-emerald-600 ring-4 ring-emerald-400/30 dark:bg-emerald-950 dark:text-emerald-300'
                    : status === 'connecting'
                    ? 'bg-amber-100 text-amber-600 dark:bg-amber-950 dark:text-amber-300'
                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {status === 'connecting' ? (
                  <Loader2 className="h-6 w-6 animate-spin" />
                ) : status === 'speaking' ? (
                  <Volume2 className="h-6 w-6" />
                ) : (
                  <Mic className="h-6 w-6" />
                )}
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/60 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            <div className="max-h-40 overflow-y-auto space-y-2 rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-950/60">
              {transcripts.length === 0 ? (
                <p className="text-center text-slate-400 py-3">
                  {status === 'connecting'
                    ? 'Preparando áudio em tempo real...'
                    : 'Fale para consultar OS, aparelhos ou atualizar status.'}
                </p>
              ) : (
                transcripts.map((line) => (
                  <div
                    key={line.id}
                    className={`rounded-lg px-2.5 py-1.5 ${
                      line.source === 'user'
                        ? 'bg-indigo-50 text-indigo-900 ml-4 dark:bg-indigo-950/60 dark:text-indigo-200'
                        : 'bg-white text-slate-800 mr-4 border border-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <span className="font-semibold">
                      {line.source === 'user' ? 'Você: ' : 'IA: '}
                    </span>
                    {line.text}
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={toggleMute}
                disabled={status !== 'listening' && status !== 'speaking'}
                className={`flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium transition disabled:opacity-40 ${
                  isMuted
                    ? 'bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-200'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                {isMuted ? 'Desmutar' : 'Mutar'}
              </button>

              <button
                type="button"
                onClick={endCall}
                className="flex items-center gap-1.5 rounded-full bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-700 transition"
              >
                <PhoneOff className="h-4 w-4" />
                Encerrar
              </button>
            </div>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          if (isOpen) {
            endCall();
          } else {
            startCall();
          }
        }}
        className="fixed bottom-[calc(env(safe-area-inset-bottom)+84px)] right-3.5 md:bottom-[72px] md:right-5 z-[997] flex h-11 w-11 md:h-12 md:w-12 items-center justify-center rounded-full bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-xl shadow-violet-600/35 border border-violet-300/30 hover:scale-105 active:scale-95 hover:shadow-2xl transition-all cursor-pointer"
        title="IA PhoneCenter (Voz)"
        aria-label="Abrir IA PhoneCenter por voz"
      >
        <Sparkles className="h-5 w-5" />
      </button>
    </>
  );
}
