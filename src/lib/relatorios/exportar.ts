'use client';

/**
 * Saída dos relatórios no navegador: planilha .xlsx (uma aba por relatório) e documento
 * para imprimir / salvar em PDF. O conteúdo vem pronto de ./regras.
 */

import * as XLSX from 'xlsx';
import { montarPlanilha, relatoriosHtml, type Relatorio } from './regras';

const FORMATO_MOEDA = '#,##0.00';

export function baixarExcel(relatorios: Relatorio[], arquivo: string): void {
  const livro = XLSX.utils.book_new();
  const usados = new Set<string>();

  for (const relatorio of relatorios) {
    const planilha = montarPlanilha(relatorio);
    const aba = XLSX.utils.aoa_to_sheet(planilha.linhas);
    aba['!cols'] = planilha.larguras.map((wch) => ({ wch }));

    const ultimaLinha = planilha.primeiraLinhaDados + relatorio.linhas.length + (relatorio.total ? 1 : 0);
    for (let l = planilha.primeiraLinhaDados; l < ultimaLinha; l += 1) {
      for (const c of planilha.colunasMoeda) {
        const celula = aba[XLSX.utils.encode_cell({ r: l, c })];
        if (celula && celula.t === 'n') celula.z = FORMATO_MOEDA;
      }
    }

    // O Excel recusa duas abas com o mesmo nome.
    let nome = planilha.nome;
    for (let n = 2; usados.has(nome); n += 1) nome = `${planilha.nome.slice(0, 28)} ${n}`;
    usados.add(nome);
    XLSX.utils.book_append_sheet(livro, aba, nome);
  }

  XLSX.writeFile(livro, arquivo);
}

/**
 * Abre o relatório numa janela e chama a impressão; em "Destino" o navegador oferece
 * "Salvar como PDF". Devolve false quando o navegador bloqueia a janela.
 */
export function imprimirRelatorios(relatorios: Relatorio[], loja: { nome: string }): boolean {
  const janela = window.open('', '_blank');
  if (!janela) return false;
  const geradoEm = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
  janela.document.write(relatoriosHtml(relatorios, loja, geradoEm));
  janela.document.close();
  janela.focus();
  setTimeout(() => janela.print(), 300);
  return true;
}
