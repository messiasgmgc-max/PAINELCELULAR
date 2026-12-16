/**
 * Configuração do modo do PDV Rápido (Minha Área) salva em `lojas.configuracoes`.
 *
 * - 'completo': fluxo tradicional (exige cliente selecionado/cadastrado no ato da venda).
 * - 'facilitado': permite fechar a venda na Minha Área sem digitar CPF/e-mail e gerar
 *   QR Code / link no WhatsApp para o próprio cliente preencher os dados, assinar o
 *   termo de garantia digitalmente e receber a notinha em PDF automaticamente.
 */

export type ModoPdvMinhaArea = 'completo' | 'facilitado';

export const MODO_PDV_PADRAO: ModoPdvMinhaArea = 'completo';

export function lerModoPdvMinhaArea(configuracoes: unknown): ModoPdvMinhaArea {
  if (!configuracoes || typeof configuracoes !== 'object' || Array.isArray(configuracoes)) {
    return MODO_PDV_PADRAO;
  }
  const bruto = (configuracoes as Record<string, unknown>).modo_pdv_minha_area;
  return bruto === 'facilitado' ? 'facilitado' : 'completo';
}

export function salvarModoPdvMinhaArea(
  configuracoesAtuais: unknown,
  modo: ModoPdvMinhaArea
): Record<string, unknown> {
  const base =
    configuracoesAtuais && typeof configuracoesAtuais === 'object' && !Array.isArray(configuracoesAtuais)
      ? { ...(configuracoesAtuais as Record<string, unknown>) }
      : {};
  return {
    ...base,
    modo_pdv_minha_area: modo === 'facilitado' ? 'facilitado' : 'completo',
  };
}
