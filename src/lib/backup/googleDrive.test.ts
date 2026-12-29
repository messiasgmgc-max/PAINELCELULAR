import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  arquivosBackupDriveExpirados,
  lerConfigGoogleDriveEnv,
  montarCorpoMultipartDrive,
  nomeArquivoAnexoDrive,
  nomeArquivoBackupDrive,
} from './googleDrive';

describe('backup Google Drive', () => {
  it('gera nome padronizado do arquivo diário', () => {
    assert.equal(nomeArquivoBackupDrive('2026-12-29'), 'phonecenter-supabase-backup-2026-12-29.json.gz');
  });

  it('converte caminho de anexo do Storage para nome seguro e único no Drive', () => {
    assert.equal(
      nomeArquivoAnexoDrive('loja-1/venda-2/comprovante-123.jpg'),
      'loja-1__venda-2__comprovante-123.jpg'
    );
  });

  it('filtra apenas backups mais antigos que a retenção configurada', () => {
    const arquivos = [
      { id: '1', name: 'phonecenter-supabase-backup-2026-11-20.json.gz' }, // 39 dias -> expirado
      { id: '2', name: 'phonecenter-supabase-backup-2026-11-29.json.gz' }, // 30 dias -> manter
      { id: '3', name: 'phonecenter-supabase-backup-2026-12-28.json.gz' }, // 1 dia -> manter
      { id: '4', name: 'planilha-qualquer.xlsx' }, // ignorar
    ];
    const exp = arquivosBackupDriveExpirados(arquivos, '2026-12-29', 30);
    assert.deepEqual(exp.map((a) => a.id), ['1']);
  });

  it('lê configuração OAuth2 refresh token ou retorna null sem env vars', () => {
    assert.equal(lerConfigGoogleDriveEnv({}), null);
    const cfg = lerConfigGoogleDriveEnv({
      GOOGLE_DRIVE_CLIENT_ID: 'cid',
      GOOGLE_DRIVE_CLIENT_SECRET: 'sec',
      GOOGLE_DRIVE_REFRESH_TOKEN: 'ref',
      GOOGLE_DRIVE_BACKUP_FOLDER_ID: 'folder123',
      GOOGLE_DRIVE_RETENCAO_DIAS: '45',
    });
    assert.deepEqual(cfg, {
      modo: 'oauth_refresh',
      clientId: 'cid',
      clientSecret: 'sec',
      refreshToken: 'ref',
      folderId: 'folder123',
      retencaoDias: 45,
    });
  });

  it('monta corpo multipart/related válido com metadata e conteúdo binário', () => {
    const payload = Buffer.from('conteudo-gzip-teste');
    const { body, contentType } = montarCorpoMultipartDrive({
      nomeArquivo: 'phonecenter-supabase-backup-2026-12-29.json.gz',
      mimeType: 'application/gzip',
      conteudo: payload,
      folderId: 'pasta-id',
      boundary: 'test_boundary',
    });
    const texto = body.toString('utf8');
    assert.equal(contentType, 'multipart/related; boundary=test_boundary');
    assert.ok(texto.includes('"name":"phonecenter-supabase-backup-2026-12-29.json.gz"'));
    assert.ok(texto.includes('"parents":["pasta-id"]'));
    assert.ok(texto.includes('conteudo-gzip-teste'));
  });
});
