import { NextResponse } from 'next/server';
import { gzipSync } from 'node:zlib';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { dataNoFusoDaLoja, exportarLoja, type BackupLoja } from '@/lib/estoque/backupLoja';
import {
  enviarBackupParaGoogleDrive,
  lerConfigGoogleDriveEnv,
  nomeArquivoBackupDrive,
} from '@/lib/backup/googleDrive';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * Backup diário completo de todos os dados do Supabase direto para o Google Drive.
 * Disparado todo dia às 00:00 (America/Sao_Paulo) via n8n/Cron com:
 *   Authorization: Bearer ${CRON_SECRET}
 *
 * Variáveis suportadas (nenhum segredo no código):
 * - CRON_SECRET
 * - GOOGLE_DRIVE_CLIENT_ID + GOOGLE_DRIVE_CLIENT_SECRET + GOOGLE_DRIVE_REFRESH_TOKEN (recomendado para Drive pessoal)
 *   OU GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON (para Drive Compartilhado / Workspace)
 * - GOOGLE_DRIVE_BACKUP_FOLDER_ID (opcional, pasta destino no Drive)
 * - GOOGLE_DRIVE_RETENCAO_DIAS (opcional, padrão 30)
 */
export async function GET(request: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || request.headers.get('authorization') !== `Bearer ${segredo}`) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }

  let configDrive;
  try {
    configDrive = lerConfigGoogleDriveEnv();
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Configuração do Google Drive inválida.' }, { status: 500 });
  }

  if (!configDrive) {
    return NextResponse.json(
      {
        error:
          'Google Drive não configurado. Defina GOOGLE_DRIVE_CLIENT_ID/GOOGLE_DRIVE_CLIENT_SECRET/GOOGLE_DRIVE_REFRESH_TOKEN ou GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON.',
      },
      { status: 503 }
    );
  }

  try {
    const agora = new Date();
    const data = dataNoFusoDaLoja(agora);

    const { data: lojasRows, error: errLojas } = await supabaseAdmin
      .from('lojas')
      .select('id, nome')
      .neq('ativo', false)
      .order('id');
    if (errLojas) throw new Error(`Falha ao listar lojas: ${errLojas.message}`);

    const lojas = (lojasRows || []) as Array<{ id: string; nome: string | null }>;
    const backupsLojas: Array<{ loja_id: string; nome: string | null; backup: BackupLoja }> = [];
    const falhas: Array<{ loja_id: string; nome: string | null; erro: string }> = [];

    for (const loja of lojas) {
      try {
        const backup = await exportarLoja(supabaseAdmin, loja.id, agora);
        backupsLojas.push({ loja_id: loja.id, nome: loja.nome, backup });
      } catch (err: any) {
        falhas.push({
          loja_id: loja.id,
          nome: loja.nome,
          erro: err?.message || 'Falha ao exportar loja.',
        });
      }
    }

    const pacote = {
      versao: 1,
      origem: 'phonecenter-supabase',
      data,
      gerado_em: agora.toISOString(),
      total_lojas: lojas.length,
      lojas_exportadas: backupsLojas.length,
      falhas,
      lojas: backupsLojas,
    };

    const json = JSON.stringify(pacote);
    const compactado = gzipSync(Buffer.from(json, 'utf8'));
    const nomeArquivo = nomeArquivoBackupDrive(data);

    const { upload, removidos } = await enviarBackupParaGoogleDrive({
      config: configDrive,
      nomeArquivo,
      conteudo: compactado,
      dataReferenciaYYYYMMDD: data,
    });

    return NextResponse.json(
      {
        ok: falhas.length === 0,
        data,
        arquivo: upload.name,
        driveFileId: upload.id,
        webViewLink: upload.webViewLink || null,
        bytes: compactado.length,
        lojas: lojas.length,
        lojasExportadas: backupsLojas.length,
        falhas: falhas.length,
        removidos,
      },
      { status: falhas.length === 0 ? 200 : 207 }
    );
  } catch (err: any) {
    console.error('[Backup Google Drive] Falha geral:', err);
    return NextResponse.json(
      { error: err?.message || 'Falha ao executar backup para o Google Drive.' },
      { status: 500 }
    );
  }
}
