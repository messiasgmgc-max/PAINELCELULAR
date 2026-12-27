'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Sparkles,
  Volume2,
  Loader2,
  X,
  RotateCcw,
} from 'lucide-react';
import {
  APIWebRTCError,
  GoogleGenAI,
  InteractionWebRTCTransport,
  type InteractionWebRTCConnection,
} from '@google/genai';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabaseClient';

export type CallStatus = 'idle' | 'connecting' | 'listening' | 'speaking' | 'error';

export type TranscriptLine = {
  id: string;
  source: 'user' | 'model';
  text: string;
  committedText?: string;
  interimText?: string;
};

export type AmbienteWebRTCInput = {
  isSecureContext?: boolean;
  hasGetUserMedia: boolean;
  hasRTCPeerConnection: boolean;
};

export type ValidacaoAmbienteWebRTC =
  | { ok: true }
  | { ok: false; code: string; message: string };

const WEBRTC_ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

const MAX_RECONNECTIONS = 3;

const TOOL_LABELS: Record<string, string> = {
  resumo_loja: 'Consultando resumo da loja...',
  consultar_aparelhos: 'Consultando estoque...',
  consultar_vendas: 'Consultando vendas...',
  listar_followups_pendentes: 'Buscando follow-ups...',
  consultar_clientes: 'Buscando cliente...',
  consultar_os: 'Consultando OS...',
  atualizar_status_os: 'Atualizando OS...',
  consultar_entregas_motoboy: 'Consultando entregas...',
  consultar_financeiro: 'Consultando financeiro...',
  consultar_ranking_metas: 'Conferindo metas...',
  consultar_garantias: 'Consultando garantias...',
  simular_taxas_maquininha: 'Calculando taxas...',
  consultar_atacado: 'Consultando atacado...',
};

export function verificarAmbienteWebRTC(env: AmbienteWebRTCInput): ValidacaoAmbienteWebRTC {
  if (env.isSecureContext === false) {
    return {
      ok: false,
      code: 'INSECURE_CONTEXT',
      message:
        'A chamada de voz exige conexão segura (HTTPS). Acesse o sistema por https://app.phonecenter.tech para usar o microfone.',
    };
  }
  if (!env.hasGetUserMedia) {
    return {
      ok: false,
      code: 'MEDIA_DEVICES_UNAVAILABLE',
      message:
        'Seu navegador não liberou acesso ao microfone neste ambiente. Abra em HTTPS no Chrome ou Safari atualizado.',
    };
  }
  if (!env.hasRTCPeerConnection) {
    return {
      ok: false,
      code: 'WEBRTC_UNAVAILABLE',
      message: 'Este navegador não oferece suporte a WebRTC para chamadas de voz em tempo real.',
    };
  }
  return { ok: true };
}

export function formatarErroChamadaLive(err: unknown): string {
  const e = err as {
    name?: string;
    message?: string;
    code?: string;
    httpStatus?: number;
    serverCode?: string;
    closeCode?: number;
  };
  const name = String(e?.name || '');
  const message = String(e?.message || '').trim();
  const upper = message.toUpperCase();
  const serverCode = String(e?.serverCode || e?.code || '').toUpperCase();
  const httpStatus = typeof e?.httpStatus === 'number' ? e.httpStatus : undefined;

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Permissão do microfone negada. Libere o microfone nas configurações do navegador e toque em "Tentar novamente".';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Nenhum microfone foi detectado neste dispositivo.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'O microfone está em uso por outro aplicativo. Feche o outro app e tente novamente.';
  }
  if (name === 'SecurityError') {
    return 'O navegador bloqueou o microfone por segurança (exige HTTPS e permissão ativa).';
  }

  if (
    httpStatus === 429 ||
    serverCode.includes('QUOTA') ||
    serverCode.includes('RATE_LIMIT') ||
    serverCode.includes('TOO_MANY_REQUESTS') ||
    upper.includes('QUOTA') ||
    upper.includes('RATE_LIMIT') ||
    upper.includes('429')
  ) {
    return 'Limite temporário da IA atingido (muitas sessões simultâneas ou cota). Aguarde alguns segundos e tente novamente.';
  }

  if (httpStatus === 401 || httpStatus === 403) {
    return `Sessão de voz recusada na autenticação WebRTC (HTTP ${httpStatus}). Toque em "Tentar novamente" para gerar um novo token.`;
  }

  if (httpStatus && httpStatus >= 500) {
    return `Servidor de voz da IA temporariamente indisponível (HTTP ${httpStatus}). Tente novamente em instantes.`;
  }

  const isWebRTCError =
    err instanceof APIWebRTCError ||
    name === 'APIWebRTCError' ||
    upper.includes('WEBRTC') ||
    upper.includes('SDP') ||
    upper.includes('DATA CHANNEL') ||
    upper.includes('PEER CONNECTION') ||
    upper.includes('1006');

  if (isWebRTCError) {
    if (upper.includes('TIMED OUT') || upper.includes('TIMEOUT')) {
      return 'Tempo esgotado na negociação WebRTC (ICE/canal de dados). Verifique sua internet ou rede Wi-Fi/4G e tente novamente.';
    }
    if (upper.includes('SDP SIGNALING REQUEST FAILED')) {
      return 'Não foi possível alcançar o servidor WebRTC do Google. Verifique sua conexão com a internet ou bloqueio de rede/VPN.';
    }
    const detalhe = httpStatus
      ? `HTTP ${httpStatus}`
      : serverCode
        ? serverCode
        : typeof e?.closeCode === 'number'
          ? `código ${e.closeCode}`
          : '';
    return detalhe
      ? `Falha na conexão WebRTC com a IA (${detalhe}). Verifique sua rede e tente novamente.`
      : `Falha na conexão WebRTC com a IA${message ? `: ${message}` : '.'}`;
  }

  if (name === 'AbortError' || upper.includes('TIMEOUT') || upper.includes('TIMED OUT')) {
    return 'Tempo esgotado ao iniciar a chamada com a IA. Verifique a conexão e tente novamente.';
  }

  return message || 'Falha na conexão com a IA PhoneCenter. Tente novamente.';
}

export function aplicarEventoTranscricao(
  prev: TranscriptLine[],
  sourceMap: Map<string, 'user' | 'model'>,
  event: Record<string, unknown>,
): { next: TranscriptLine[]; speaker?: 'user' | 'model' } {
  const eventType = String(event.event_type || event.type || '');
  const transcriptId = String(event.transcript_id || 'default');

  if (eventType === 'output.transcript.start') {
    const source: 'user' | 'model' = event.source === 'user' ? 'user' : 'model';
    sourceMap.set(transcriptId, source);
    const initialText = typeof event.text === 'string' ? event.text : '';
    if (!initialText) {
      return { next: prev, speaker: source };
    }
    const idx = prev.findIndex((t) => t.id === transcriptId);
    if (idx >= 0) {
      const updated = [...prev];
      updated[idx] = {
        ...updated[idx],
        source,
        committedText: initialText,
        interimText: '',
        text: initialText,
      };
      return { next: updated, speaker: source };
    }
    return {
      next: [
        ...prev.slice(-15),
        {
          id: transcriptId,
          source,
          committedText: initialText,
          interimText: '',
          text: initialText,
        },
      ],
      speaker: source,
    };
  }

  if (eventType === 'output.transcript.delta') {
    const source: 'user' | 'model' =
      sourceMap.get(transcriptId) ?? (event.source === 'user' ? 'user' : 'model');
    sourceMap.set(transcriptId, source);
    const deltaText = typeof event.text === 'string' ? event.text : '';
    const isInterim = event.transcription_type === 'interim';

    const idx = prev.findIndex((t) => t.id === transcriptId);
    if (idx >= 0) {
      const current = prev[idx];
      const committedBase = current.committedText ?? current.text;
      const nextCommitted = isInterim ? committedBase : committedBase + deltaText;
      const nextInterim = isInterim ? deltaText : '';
      const combined = nextCommitted + nextInterim;
      const updated = [...prev];
      updated[idx] = {
        ...current,
        source,
        committedText: nextCommitted,
        interimText: nextInterim,
        text: combined,
      };
      return { next: updated, speaker: source };
    }

    if (!deltaText) {
      return { next: prev, speaker: source };
    }

    return {
      next: [
        ...prev.slice(-15),
        {
          id: transcriptId,
          source,
          committedText: isInterim ? '' : deltaText,
          interimText: isInterim ? deltaText : '',
          text: deltaText,
        },
      ],
      speaker: source,
    };
  }

  if (eventType === 'output.transcript.stop') {
    const speaker = sourceMap.get(transcriptId);
    const idx = prev.findIndex((t) => t.id === transcriptId);
    if (idx >= 0 && prev[idx].interimText) {
      const updated = [...prev];
      const finalText = (prev[idx].committedText ?? '') + (prev[idx].interimText ?? '');
      updated[idx] = {
        ...prev[idx],
        committedText: finalText,
        interimText: '',
        text: finalText,
      };
      return { next: updated, speaker };
    }
    return { next: prev, speaker };
  }

  return { next: prev };
}

async function lerJsonSeguro(res: Response): Promise<Record<string, any>> {
  const raw = await res.text();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, any>;
  } catch {
    return { error: `Resposta inválida do servidor (HTTP ${res.status}).` };
  }
}

async function obterMicrofoneComFallback(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (err: unknown) {
    const name = (err as { name?: string })?.name;
    if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
      return await navigator.mediaDevices.getUserMedia({ audio: true });
    }
    throw err;
  }
}

export function PhoneCenterLiveButton() {
  const { usuario } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [status, setStatus] = useState<CallStatus>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [activeToolLabel, setActiveToolLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptLine[]>([]);

  const sessionRef = useRef<InteractionWebRTCConnection | null>(null);
  const transportRef = useRef<InteractionWebRTCTransport | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const transcriptSourcesRef = useRef<Map<string, 'user' | 'model'>>(new Map());
  const activeRef = useRef(false);
  const callGenerationRef = useRef(0);
  const statusRef = useRef<CallStatus>('idle');

  const updateStatus = useCallback((next: CallStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const ensureAudioPlaying = useCallback(() => {
    const audioEl = audioElementRef.current;
    if (!audioEl || !audioEl.srcObject) return;
    audioEl.muted = false;
    audioEl.volume = 1;
    try {
      const playPromise = audioEl.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => setAudioBlocked(false))
          .catch(() => setAudioBlocked(true));
      }
    } catch {
      setAudioBlocked(true);
    }
  }, []);

  const cleanupCall = useCallback((options?: { endServerSession?: boolean }) => {
    const endServerSession = options?.endServerSession ?? false;
    callGenerationRef.current += 1;
    activeRef.current = false;

    const prevSession = sessionRef.current;
    sessionRef.current = null;

    const prevTransport = transportRef.current;
    transportRef.current = null;

    if (prevSession) {
      if (endServerSession) {
        void prevSession
          .cancel()
          .catch(() => {
            try {
              prevSession.detach();
            } catch {
              // ignora erro ao desconectar
            }
          });
      } else {
        try {
          prevSession.detach();
        } catch {
          // ignora erro ao desconectar sessão
        }
      }
    } else if (prevTransport) {
      try {
        prevTransport.close();
      } catch {
        // ignora erro ao fechar transporte
      }
    }

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignora erro ao parar track
        }
      });
      mediaStreamRef.current = null;
    }

    if (audioElementRef.current) {
      try {
        audioElementRef.current.pause();
        audioElementRef.current.srcObject = null;
      } catch {
        // ignora erro ao limpar elemento de áudio
      }
    }

    transcriptSourcesRef.current.clear();
    setIsMuted(false);
    setAudioBlocked(false);
    setActiveToolLabel(null);
  }, []);

  useEffect(() => {
    return () => {
      cleanupCall({ endServerSession: true });
    };
  }, [cleanupCall]);

  const executeTool = useCallback(async (name: string, args: Record<string, unknown>) => {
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

      const data = await lerJsonSeguro(res);
      if (!res.ok) {
        return { ok: false, error: data?.error || `Erro ao executar ferramenta (HTTP ${res.status}).` };
      }
      return data;
    } catch (err: unknown) {
      const e = err as { name?: string; message?: string };
      if (e?.name === 'AbortError') {
        return { ok: false, error: `Tempo esgotado ao consultar ${name}.` };
      }
      return { ok: false, error: e?.message || 'Erro de rede ao executar ferramenta.' };
    } finally {
      window.clearTimeout(timeoutId);
    }
  }, []);

  const startCall = useCallback(async () => {
    if (
      statusRef.current === 'connecting' ||
      statusRef.current === 'listening' ||
      statusRef.current === 'speaking'
    ) {
      return;
    }

    setIsOpen(true);
    setErrorMsg(null);
    setAudioBlocked(false);
    setActiveToolLabel(null);
    setTranscripts([]);
    transcriptSourcesRef.current.clear();

    const envCheck = verificarAmbienteWebRTC({
      isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : true,
      hasGetUserMedia:
        typeof navigator !== 'undefined' &&
        typeof navigator.mediaDevices?.getUserMedia === 'function',
      hasRTCPeerConnection: typeof RTCPeerConnection === 'function',
    });

    if (!envCheck.ok) {
      setErrorMsg(envCheck.message);
      updateStatus('error');
      return;
    }

    const myGen = callGenerationRef.current + 1;
    callGenerationRef.current = myGen;
    activeRef.current = true;
    updateStatus('connecting');

    const audioEl = audioElementRef.current;
    if (audioEl) {
      audioEl.autoplay = true;
      audioEl.muted = false;
      audioEl.volume = 1;
      (audioEl as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
    }

    let localStream: MediaStream | null = null;
    const isStale = () => !activeRef.current || callGenerationRef.current !== myGen;

    try {
      // 1. Solicita microfone imediatamente dentro do gesto de clique do usuário (obrigatório em iOS/Safari)
      localStream = await obterMicrofoneComFallback();
      if (isStale()) {
        localStream.getTracks().forEach((t) => t.stop());
        return;
      }
      mediaStreamRef.current = localStream;

      // 2. Cria sessão efêmera autenticada no servidor
      const { data: sessionData } = await supabase.auth.getSession();
      if (isStale()) return;

      const token = sessionData.session?.access_token;
      const sessionController = new AbortController();
      const sessionTimer = window.setTimeout(() => sessionController.abort(), 20_000);

      let sessionRes: Response;
      try {
        sessionRes = await fetch('/api/ai/live/session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          signal: sessionController.signal,
        });
      } finally {
        window.clearTimeout(sessionTimer);
      }

      if (isStale()) return;

      const sessionJson = await lerJsonSeguro(sessionRes);
      if (!sessionRes.ok || !sessionJson.interactionId || !sessionJson.authToken) {
        const err = Object.assign(
          new Error(
            sessionJson?.error ||
              `Não foi possível iniciar a sessão de voz (HTTP ${sessionRes.status}).`,
          ),
          {
            httpStatus: sessionRes.status,
            serverCode: sessionJson?.code,
          },
        );
        throw err;
      }

      // 3. Conecta WebRTC direto do navegador para o Gemini Live Interactions (v1beta)
      const clientAi = new GoogleGenAI({
        apiKey: String(sessionJson.authToken),
        apiVersion: 'v1beta',
      });

      const transport = new InteractionWebRTCTransport({
        mediaStream: localStream,
        audioElement: audioEl,
        rtcConfiguration: {
          iceServers: WEBRTC_ICE_SERVERS,
        },
        onPeerConnection: (pc) => {
          pc.addEventListener('track', () => {
            if (isStale()) return;
            window.setTimeout(() => {
              if (!isStale()) ensureAudioPlaying();
            }, 0);
          });
        },
      });
      transportRef.current = transport;

      const interactionId = String(sessionJson.interactionId);
      let currentSession: InteractionWebRTCConnection | null =
        await clientAi.interactions.connect(
          interactionId,
          { transport, api_version: 'v1beta' },
          { timeout_ms: 30_000 },
        );

      if (isStale()) {
        void currentSession.cancel().catch(() => {
          try {
            currentSession?.detach();
          } catch {
            // ignora erro ao descartar sessão obsoleta
          }
        });
        return;
      }

      sessionRef.current = currentSession;
      updateStatus('listening');
      ensureAudioPlaying();

      let reconnectCount = 0;

      while (currentSession && !isStale()) {
        let shouldReconnect = false;

        for await (const rawEvent of currentSession.receive()) {
          if (isStale()) break;

          const event = rawEvent as unknown as Record<string, unknown>;
          const eventType = String(event?.event_type || event?.type || '');

          if (
            eventType === 'output.transcript.start' ||
            eventType === 'output.transcript.delta' ||
            eventType === 'output.transcript.stop'
          ) {
            const transcriptId = String(event.transcript_id || 'default');
            let speaker: 'user' | 'model' | undefined;
            if (eventType === 'output.transcript.start') {
              speaker = event.source === 'user' ? 'user' : 'model';
              transcriptSourcesRef.current.set(transcriptId, speaker);
            } else {
              speaker =
                transcriptSourcesRef.current.get(transcriptId) ??
                (event.source === 'user' ? 'user' : event.source === 'model' ? 'model' : undefined);
            }

            setTranscripts((prev) =>
              aplicarEventoTranscricao(prev, transcriptSourcesRef.current, event).next,
            );

            if (eventType === 'output.transcript.stop') {
              updateStatus('listening');
            } else if (speaker === 'model') {
              updateStatus('speaking');
            } else if (speaker === 'user') {
              updateStatus('listening');
            }
          } else if (eventType === 'output.interrupted') {
            updateStatus('listening');
          } else if (eventType === 'interaction.status_update') {
            const srvStatus = String(event.status || '');
            if (srvStatus === 'idle') {
              setActiveToolLabel(null);
              updateStatus('listening');
            } else if (srvStatus === 'failed' || srvStatus === 'budget_exceeded') {
              throw Object.assign(
                new Error(
                  srvStatus === 'budget_exceeded'
                    ? 'Limite de uso da sessão de voz atingido.'
                    : 'A sessão de voz falhou no servidor da IA.',
                ),
                { serverCode: srvStatus },
              );
            }
          } else if (eventType === 'error') {
            const errObj = (event.error || {}) as { code?: string; message?: string };
            throw Object.assign(
              new Error(errObj.message || 'Erro retornado pela IA durante a chamada.'),
              { serverCode: errObj.code },
            );
          } else if (eventType === 'function_call' || eventType === 'tool_call') {
            const fc = (event.function_call || {}) as {
              name?: string;
              arguments?: Record<string, unknown>;
            };
            const callId = String(event.call_id || event.id || '');
            const fnName = String(event.name || fc.name || '');
            const fnArgs =
              (event.arguments as Record<string, unknown>) ||
              (event.args as Record<string, unknown>) ||
              fc.arguments ||
              {};

            if (fnName) {
              setActiveToolLabel(TOOL_LABELS[fnName] || 'Consultando sistema...');
              const toolResult = await executeTool(fnName, fnArgs);
              setActiveToolLabel(null);
              if (isStale()) break;

              await currentSession.send({
                event_type: 'function_result',
                call_id: callId,
                name: fnName,
                is_error: toolResult?.ok === false,
                result: toolResult,
              });
            }
          } else if (eventType === 'interaction.requires_reconnection') {
            shouldReconnect = true;
            break;
          } else if (
            eventType === 'interaction.completed' ||
            eventType === 'interaction.cancelled'
          ) {
            break;
          }
        }

        if (isStale()) break;

        if (shouldReconnect) {
          reconnectCount += 1;
          if (reconnectCount > MAX_RECONNECTIONS) {
            throw new Error(
              'A chamada caiu várias vezes durante a reconexão automática. Tente iniciar novamente.',
            );
          }
          updateStatus('connecting');
          try {
            currentSession.detach();
          } catch {
            // ignora erro no detach antes de reconectar
          }
          const reconnected = await clientAi.interactions.connect(
            interactionId,
            { transport, api_version: 'v1beta' },
            { timeout_ms: 30_000 },
          );
          if (isStale()) {
            void reconnected.cancel().catch(() => {
              try {
                reconnected.detach();
              } catch {
                // ignora erro ao descartar sessão reconectada obsoleta
              }
            });
            break;
          }
          currentSession = reconnected;
          sessionRef.current = reconnected;
          updateStatus('listening');
          ensureAudioPlaying();
          continue;
        }

        // Loop encerrou de forma limpa pelo servidor
        cleanupCall({ endServerSession: false });
        updateStatus('idle');
        break;
      }
    } catch (err: unknown) {
      const wasActive = !isStale();
      if (localStream && !mediaStreamRef.current) {
        localStream.getTracks().forEach((t) => t.stop());
      }
      if (wasActive) {
        console.error('[PhoneCenterLiveButton] Erro na chamada WebRTC:', err);
        setErrorMsg(formatarErroChamadaLive(err));
        updateStatus('error');
      }
      cleanupCall({ endServerSession: false });
    }
  }, [cleanupCall, ensureAudioPlaying, executeTool, updateStatus]);

  const toggleMute = useCallback(() => {
    const nextMuted = !isMuted;
    if (transportRef.current) {
      transportRef.current.setAudioEnabled(!nextMuted);
    } else if (mediaStreamRef.current) {
      mediaStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
    } else {
      return;
    }
    setIsMuted(nextMuted);
  }, [isMuted]);

  const endCall = useCallback(() => {
    cleanupCall({ endServerSession: true });
    setErrorMsg(null);
    updateStatus('idle');
    setIsOpen(false);
  }, [cleanupCall, updateStatus]);

  if (!usuario) return null;

  const statusLabel =
    activeToolLabel ||
    (status === 'connecting'
      ? 'Conectando...'
      : status === 'listening'
        ? isMuted
          ? 'Microfone mutado'
          : 'Ouvindo você...'
        : status === 'speaking'
          ? 'IA falando...'
          : status === 'error'
            ? 'Erro na chamada'
            : 'Pronta para conversar');

  return (
    <>
      {/* Elemento de áudio montado no DOM com playsInline para evitar bloqueio de autoplay no mobile/Safari */}
      <audio ref={audioElementRef} autoPlay playsInline className="hidden" />

      {isOpen && (
        <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+140px)] left-4 right-4 sm:left-auto sm:right-5 sm:w-96 md:bottom-[132px] z-[999] max-w-[calc(100vw-2rem)] rounded-2xl border border-white/15 bg-card text-card-foreground shadow-lg max-h-[calc(100dvh-11rem)] overflow-y-auto motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-none">Phone Center · IA Live</p>
                <p className="text-xs text-muted-foreground mt-0.5 truncate">{statusLabel}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={endCall}
              className="grid size-11 place-items-center rounded-lg hover:bg-muted"
              title="Fechar"
              aria-label="Fechar chamada de voz"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="p-4 space-y-3">
            <div className="flex items-center justify-center py-2">
              <div
                className={`flex h-14 w-14 items-center justify-center rounded-full transition-colors motion-reduce:transition-none ${
                  status === 'speaking'
                    ? 'bg-violet-100 text-violet-600 ring-4 ring-violet-400/40 motion-safe:animate-pulse dark:bg-violet-950 dark:text-violet-300'
                    : status === 'listening'
                      ? 'bg-emerald-100 text-emerald-600 ring-4 ring-emerald-400/30 dark:bg-emerald-950 dark:text-emerald-300'
                      : status === 'connecting'
                        ? 'bg-amber-100 text-amber-600 dark:bg-amber-950 dark:text-amber-300'
                        : status === 'error'
                          ? 'bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-300'
                          : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {status === 'connecting' ? (
                  <Loader2 className="h-6 w-6 motion-safe:animate-spin" />
                ) : status === 'speaking' ? (
                  <Volume2 className="h-6 w-6" />
                ) : isMuted ? (
                  <MicOff className="h-6 w-6" />
                ) : (
                  <Mic className="h-6 w-6" />
                )}
              </div>
            </div>

            {audioBlocked && (status === 'listening' || status === 'speaking') && (
              <button
                type="button"
                onClick={ensureAudioPlaying}
                className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-amber-500/20 border border-amber-400/40 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/30 transition"
              >
                <Volume2 className="h-4 w-4" />
                Toque para liberar o áudio da IA
              </button>
            )}

            {errorMsg && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/60 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            <div className="max-h-52 overflow-y-auto space-y-3 rounded-xl bg-muted p-3 text-sm leading-relaxed">
              {transcripts.length === 0 ? (
                <p className="text-center text-slate-400 py-3">
                  {status === 'connecting'
                    ? 'Preparando áudio em tempo real...'
                    : status === 'error'
                      ? 'Clique em "Tentar novamente" para reconectar.'
                      : 'Pergunte, por exemplo, “Quais aparelhos estão há mais tempo no estoque?”'}
                </p>
              ) : (
                transcripts.map((line) => (
                  <div
                    key={line.id}
                    className={`rounded-lg px-2.5 py-1.5 ${
                      line.source === 'user'
                        ? 'bg-blue-600 text-white ml-6'
                        : 'bg-card text-card-foreground mr-6 border border-border'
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

            <div className="flex items-center justify-center gap-2.5 pt-1">
              {status === 'error' || status === 'idle' ? (
                <button
                  type="button"
                  onClick={() => void startCall()}
                  className="flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 transition"
                >
                  <RotateCcw className="h-4 w-4" />
                  Tentar novamente
                </button>
              ) : (
                <button
                  type="button"
                  aria-pressed={isMuted} onClick={toggleMute}
                  disabled={status !== 'listening' && status !== 'speaking'}
                  className={`flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition disabled:opacity-40 ${
                    isMuted
                      ? 'bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-200'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  {isMuted ? 'Ativar mic.' : 'Silenciar'}
                </button>
              )}

              <button
                type="button"
                onClick={endCall}
                className="flex items-center gap-1.5 min-h-11 rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700 transition"
              >
                <PhoneOff className="h-4 w-4" />
                {status === 'error' || status === 'idle' ? 'Fechar' : 'Encerrar'}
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
            void startCall();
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
