import { chaveModelo, normalizarCapacidade, normalizarCor, normalizarModelo } from '@/lib/pdv/cadastroRapido';

function campo(valor: unknown, limite = 100): string {
  return typeof valor === 'string' ? valor.trim().slice(0, limite) : '';
}

function bateria(valor: unknown): number | undefined {
  if (typeof valor !== 'string' && typeof valor !== 'number') return undefined;
  const texto = String(valor).trim().replace(/%$/, '');
  return /^(?:[1-9][0-9]?|100)$/.test(texto) ? Number(texto) : undefined;
}

function modelo(valor: unknown) {
  return normalizarModelo(campo(valor).replace(/\s+\d+\s*(?:GB|TB)\b/i, ''));
}

type Resultado = { erro: string } | { dados: Record<string, string>; bateriaDivergente?: string };

export function compararUpgradeUsb(esperado: Record<string, unknown>, leitura: Record<string, unknown>): Resultado {
  const imei = campo(leitura.imei).replace(/[\s.-]/g, '');
  const imeiEsperado = campo(esperado.imei).replace(/[\s.-]/g, '');
  const modeloLido = modelo(leitura.modelo);
  const modeloEsperado = modelo(esperado.modelo);
  const cap = normalizarCapacidade(campo(leitura.capacidade));
  const capEsperada = normalizarCapacidade(campo(esperado.capacidade) || campo(esperado.modelo).match(/\d+\s*(?:GB|TB)\b/i)?.[0]);

  if (!/^\d{15}$/.test(imei)) return { erro: 'A leitura USB ainda não trouxe um IMEI de 15 dígitos.' };
  if (imeiEsperado && (!/^\d{4,15}$/.test(imeiEsperado) || !imei.endsWith(imeiEsperado))) {
    return { erro: 'O IMEI lido difere do IMEI informado na fila. Confira o aparelho selecionado.' };
  }
  if (!modeloLido || !modeloEsperado || chaveModelo(modeloLido) !== chaveModelo(modeloEsperado)) {
    return { erro: `Modelo da fila: ${modeloEsperado || 'a conferir'}. Modelo lido: ${modeloLido || 'indisponível'}.` };
  }
  if (capEsperada && cap !== capEsperada) {
    return { erro: `Capacidade na fila: ${capEsperada}. Capacidade lida: ${cap || 'indisponível'}.` };
  }

  const saude = bateria(leitura.bateria);
  const saudeEsperada = bateria(esperado.saude_bateria);
  const corLida = campo(leitura.cor);
  const cor = /^(?:n\/d|desconhecida|não informada|unknown|default)$/i.test(corLida) ? null : normalizarCor(corLida);
  const obs = [campo(esperado.observacoes, 1000), campo(leitura.observacoes, 600)].filter(Boolean).join(' | ');
  const marca = campo(leitura.marca);
  return {
    dados: {
      imei, modelo: modeloLido,
      ...(marca ? { marca } : {}),
      ...(cap ? { capacidade: cap } : {}),
      ...(cor ? { cor } : {}),
      ...(saude ? { saude_bateria: `${saude}%` } : {}),
      ...(obs ? { observacoes: obs } : {}),
      condicao: esperado.condicao === 'novo' ? 'novo' : 'seminovo',
    },
    ...(saudeEsperada && saude !== saudeEsperada
      ? { bateriaDivergente: `Bateria na fila: ${saudeEsperada}%. Leitura USB: ${saude ? `${saude}%` : 'indisponível'}.` }
      : {}),
  };
}
