import test from 'node:test';
import assert from 'node:assert/strict';
import { APIWebRTCError } from '@google/genai';

type LiveButtonModule = typeof import('@/components/ai/PhoneCenterLiveButton');

let cachedModule: LiveButtonModule | null = null;

async function carregarModulo(): Promise<LiveButtonModule> {
  if (!cachedModule) {
    // Garante carga segura de supabaseClient em ambientes CI sem .env
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
      process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
    }
    if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
    }
    cachedModule = await import('@/components/ai/PhoneCenterLiveButton');
  }
  return cachedModule;
}

test('verificarAmbienteWebRTC bloqueia contexto inseguro (HTTP) com mensagem clara', async () => {
  const { verificarAmbienteWebRTC } = await carregarModulo();
  const res = verificarAmbienteWebRTC({
    isSecureContext: false,
    hasGetUserMedia: false,
    hasRTCPeerConnection: true,
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.code, 'INSECURE_CONTEXT');
    assert.match(res.message, /HTTPS/i);
  }
});

test('verificarAmbienteWebRTC bloqueia ausência de mediaDevices/getUserMedia', async () => {
  const { verificarAmbienteWebRTC } = await carregarModulo();
  const res = verificarAmbienteWebRTC({
    isSecureContext: true,
    hasGetUserMedia: false,
    hasRTCPeerConnection: true,
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.code, 'MEDIA_DEVICES_UNAVAILABLE');
    assert.match(res.message, /microfone/i);
  }
});

test('verificarAmbienteWebRTC bloqueia ausência de RTCPeerConnection', async () => {
  const { verificarAmbienteWebRTC } = await carregarModulo();
  const res = verificarAmbienteWebRTC({
    isSecureContext: true,
    hasGetUserMedia: true,
    hasRTCPeerConnection: false,
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.code, 'WEBRTC_UNAVAILABLE');
    assert.match(res.message, /WebRTC/i);
  }
});

test('verificarAmbienteWebRTC aprova ambiente HTTPS com microfone e WebRTC', async () => {
  const { verificarAmbienteWebRTC } = await carregarModulo();
  const res = verificarAmbienteWebRTC({
    isSecureContext: true,
    hasGetUserMedia: true,
    hasRTCPeerConnection: true,
  });
  assert.deepEqual(res, { ok: true });
});

test('formatarErroChamadaLive traduz erros de permissão e hardware do microfone', async () => {
  const { formatarErroChamadaLive } = await carregarModulo();
  const negado = formatarErroChamadaLive(
    Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }),
  );
  assert.match(negado, /Permissão do microfone negada/i);

  const semMic = formatarErroChamadaLive(
    Object.assign(new Error('Requested device not found'), { name: 'NotFoundError' }),
  );
  assert.match(semMic, /Nenhum microfone/i);

  const ocupado = formatarErroChamadaLive(
    Object.assign(new Error('Device in use'), { name: 'NotReadableError' }),
  );
  assert.match(ocupado, /outro aplicativo/i);
});

test('formatarErroChamadaLive diagnostica erros APIWebRTCError (HTTP 429, 401, timeout e 1006)', async () => {
  const { formatarErroChamadaLive } = await carregarModulo();

  const quota = formatarErroChamadaLive(
    new APIWebRTCError({
      message: 'WebRTC SDP signaling failed with HTTP status 429.',
      httpStatus: 429,
    }),
  );
  assert.match(quota, /Limite temporário/i);

  const auth = formatarErroChamadaLive(
    new APIWebRTCError({
      message: 'WebRTC SDP signaling failed with HTTP status 401.',
      httpStatus: 401,
    }),
  );
  assert.match(auth, /HTTP 401/i);

  const timeout = formatarErroChamadaLive(
    new APIWebRTCError({
      message: 'Timed out waiting for WebRTC events data channel to open.',
      closeCode: 1006,
    }),
  );
  assert.match(timeout, /Tempo esgotado na negociação WebRTC/i);

  const close1006 = formatarErroChamadaLive(
    new APIWebRTCError({
      message: 'The live interaction connection closed with code 1006.',
      closeCode: 1006,
    }),
  );
  assert.match(close1006, /código 1006/i);
});

test('aplicarEventoTranscricao preserva source do start nos deltas sem source e trata interim/final', async () => {
  const { aplicarEventoTranscricao } = await carregarModulo();
  const sourceMap = new Map<string, 'user' | 'model'>();

  let state = aplicarEventoTranscricao([], sourceMap, {
    event_type: 'output.transcript.start',
    transcript_id: 'tr_user_1',
    source: 'user',
  });
  assert.equal(state.speaker, 'user');
  assert.equal(state.next.length, 0);

  // Delta sem campo source deve herdar 'user' do start
  state = aplicarEventoTranscricao(state.next, sourceMap, {
    event_type: 'output.transcript.delta',
    transcript_id: 'tr_user_1',
    transcription_type: 'interim',
    text: 'Quantos quinze',
  });
  assert.equal(state.speaker, 'user');
  assert.equal(state.next.length, 1);
  assert.equal(state.next[0].source, 'user');
  assert.equal(state.next[0].text, 'Quantos quinze');

  // Novo interim substitui o interim anterior sem duplicar
  state = aplicarEventoTranscricao(state.next, sourceMap, {
    event_type: 'output.transcript.delta',
    transcript_id: 'tr_user_1',
    transcription_type: 'interim',
    text: 'Quantos 15 Pro Max',
  });
  assert.equal(state.next[0].text, 'Quantos 15 Pro Max');

  // Final consolida texto comprometido e limpa interim
  state = aplicarEventoTranscricao(state.next, sourceMap, {
    event_type: 'output.transcript.delta',
    transcript_id: 'tr_user_1',
    transcription_type: 'final',
    text: 'Quantos 15 Pro Max tem?',
  });
  assert.equal(state.next[0].source, 'user');
  assert.equal(state.next[0].text, 'Quantos 15 Pro Max tem?');
  assert.equal(state.next[0].interimText, '');

  // Fala do modelo cria nova linha com source 'model'
  state = aplicarEventoTranscricao(state.next, sourceMap, {
    event_type: 'output.transcript.start',
    transcript_id: 'tr_model_1',
    source: 'model',
  });
  state = aplicarEventoTranscricao(state.next, sourceMap, {
    event_type: 'output.transcript.delta',
    transcript_id: 'tr_model_1',
    text: 'Temos 4 ',
  });
  state = aplicarEventoTranscricao(state.next, sourceMap, {
    event_type: 'output.transcript.delta',
    transcript_id: 'tr_model_1',
    text: 'unidades disponíveis.',
  });
  assert.equal(state.next.length, 2);
  assert.equal(state.next[1].source, 'model');
  assert.equal(state.next[1].text, 'Temos 4 unidades disponíveis.');
});
