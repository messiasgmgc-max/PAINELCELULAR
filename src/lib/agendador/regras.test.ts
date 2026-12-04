import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { horaNaLoja, motivoParaNaoRodar, TAREFAS_AGENDADAS, tarefasDevidas } from './regras';

const as = (iso: string) => new Date(iso);
const ids = (agora: string, ultima: Record<string, string> = {}) => tarefasDevidas(as(agora), ultima).map((t) => t.id);

describe('Agendador interno', () => {
  it('usa o horário de Brasília', () => {
    assert.equal(horaNaLoja(as('2026-12-04T12:30:00Z')), 9);
    assert.equal(horaNaLoja(as('2026-12-04T02:00:00Z')), 23);
  });

  it('cada tarefa roda uma vez por dia, dentro do horário', () => {
    assert.deepEqual(ids('2026-12-04T05:00:00Z'), []); // 02h
    assert.deepEqual(ids('2026-12-04T06:10:00Z'), ['backup-diario']); // 03h10
    assert.deepEqual(ids('2026-12-04T12:05:00Z'), ['backup-diario', 'crediario-cobrancas']); // 09h05
    assert.deepEqual(ids('2026-12-04T12:05:00Z', { 'backup-diario': '2026-12-04' }), ['crediario-cobrancas']);
    assert.deepEqual(ids('2026-12-04T12:05:00Z', { 'backup-diario': '2026-12-04', 'crediario-cobrancas': '2026-12-04' }), []);
    assert.deepEqual(ids('2026-12-05T12:05:00Z', { 'backup-diario': '2026-12-04', 'crediario-cobrancas': '2026-12-04' }), ['backup-diario', 'crediario-cobrancas']);
  });

  it('cobrança não sai à noite, mesmo se o servidor reiniciar', () => {
    assert.deepEqual(ids('2026-12-04T22:30:00Z'), ['backup-diario']); // 19h30
  });

  it('só roda em produção, com o segredo, e pode ser desligado', () => {
    assert.equal(motivoParaNaoRodar({ NODE_ENV: 'production', CRON_SECRET: 'x' }), null);
    assert.equal(motivoParaNaoRodar({ NODE_ENV: 'production' }), 'sem_segredo');
    assert.equal(motivoParaNaoRodar({ NODE_ENV: 'development', CRON_SECRET: 'x' }), 'desenvolvimento');
    assert.equal(motivoParaNaoRodar({ NODE_ENV: 'production', CRON_SECRET: 'x', AGENDADOR_INTERNO: 'OFF' }), 'desligado');
  });

  it('toda rota agendada existe', () => {
    for (const t of TAREFAS_AGENDADAS) assert.ok(existsSync(`src/app${t.rota}/route.ts`), t.rota);
  });
});
