import { NextResponse } from 'next/server';
import { gzipSync } from 'node:zlib';
import { supabaseAdmin } from '@/integrations/supabase/server';
import { dataNoFusoDaLoja, exportarLoja, type BackupLoja } from '@/lib/estoque/backupLoja';
import {
  enviarArquivoParaPastaDrive,
  enviarBackupParaGoogleDrive,
  garantirPastaDrive,
  lerConfigGoogleDriveEnv,
  listarNomesNaPastaDrive,
  nomeArquivoAnexoDrive,
  nomeArquivoBackupDrive,
  obterAccessTokenGoogleDrive,
} from '@/lib/backup/googleDrive';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

const BUCKET_ANEXOS = 'vendas-anexos';
const PASTA_DRIVE_ANEXOS = 'vendas-anexos';

function extensaoDoMime(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes('pdf')) return 'pdf';
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  return 'jpg';
}

function inferirMimePorNome(nome: string): string {
  const lower = nome.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

async function listarArquivosRecursivo(prefixo: string = ''): Promise<string[]> {
  const caminhos: string[] = [];
  let offset = 0;
  const pageSize = 1000;

  while (true) {
    const { data, error } = await supabaseAdmin.storage
      .from(BUCKET_ANEXOS)
      .list(prefixo, { limit: pageSize, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) {
      console.warn(`[Backup Google Drive] Erro ao listar ${BUCKET_ANEXOS}/${prefixo}:`, error.message);
      break;
    }
    const items = data || [];
    if (items.length === 0) break;

    for (const item of items) {
      if (!item.name || item.name === '.emptyFolderPlaceholder') continue;
      const caminhoCompleto = prefixo ? `${prefixo}/${item.name}` : item.name;
      // Pastas no Supabase Storage vêm com id === null
      if (!item.id) {
        const sub = await listarArquivosRecursivo(caminhoCompleto);
        caminhos.push(...sub);
      } else {
        caminhos.push(caminhoCompleto);
      }
    }

    if (items.length < pageSize) break;
    offset += pageSize;
  }

  return caminhos;
}

/**
 * Backup diário completo de todos os dados do Supabase direto para o Google Drive:
 * 1) Banco de dados (todas as lojas ativas em .json.gz)
 * 2) Imagens, comprovantes, fotos de IMEI/upgrade e assinaturas (bucket `vendas-anexos`
 *    + anexos base64 inline de `vendas.anexos`, de forma incremental — só envia o que falta no Drive).
 *
 * Disparado todo dia às 00:00 (America/Sao_Paulo) via n8n/Cron com:
 *   Authorization: Bearer ${CRON_SECRET}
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

  const incluirAnexos = new URL(request.url).searchParams.get('incluirAnexos') !== '0';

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

    const token = await obterAccessTokenGoogleDrive(configDrive);

    const { upload, removidos } = await enviarBackupParaGoogleDrive({
      config: configDrive,
      token,
      nomeArquivo,
      conteudo: compactado,
      dataReferenciaYYYYMMDD: data,
    });

    // Sincronização incremental de imagens, comprovantes, fotos de aparelho e assinaturas no Drive
    const resumoAnexos = {
      encontrados: 0,
      jaNoDrive: 0,
      enviados: 0,
      falhas: 0,
      pastaDriveId: null as string | null,
    };

    if (incluirAnexos) {
      try {
        const pastaAnexosId = await garantirPastaDrive({
          token,
          nomePasta: PASTA_DRIVE_ANEXOS,
          parentId: configDrive.folderId,
        });
        resumoAnexos.pastaDriveId = pastaAnexosId;

        const jaExistentes = await listarNomesNaPastaDrive({ token, folderId: pastaAnexosId });

        // 1) Arquivos do bucket Storage `vendas-anexos`
        const arquivosStorage = await listarArquivosRecursivo('');
        const caminhosJaEnfileirados = new Set<string>();

        for (const caminho of arquivosStorage) {
          resumoAnexos.encontrados += 1;
          caminhosJaEnfileirados.add(caminho);
          const nomeNoDrive = nomeArquivoAnexoDrive(caminho);
          if (jaExistentes.has(nomeNoDrive)) {
            resumoAnexos.jaNoDrive += 1;
            continue;
          }
          try {
            const { data: blob, error: dlErr } = await supabaseAdmin.storage.from(BUCKET_ANEXOS).download(caminho);
            if (dlErr || !blob) throw dlErr || new Error('Arquivo vazio');
            const buffer = Buffer.from(await blob.arrayBuffer());
            const mimeType =
              blob.type && blob.type !== 'application/octet-stream' ? blob.type : inferirMimePorNome(caminho);
            await enviarArquivoParaPastaDrive({
              token,
              folderId: pastaAnexosId,
              nomeArquivo: nomeNoDrive,
              mimeType,
              conteudo: buffer,
            });
            jaExistentes.add(nomeNoDrive);
            resumoAnexos.enviados += 1;
          } catch (errUp) {
            resumoAnexos.falhas += 1;
            console.warn(`[Backup Google Drive] Falha ao enviar anexo ${caminho}:`, errUp);
          }
        }

        // 2) Anexos inline em base64 dentro de `vendas.anexos` (imagens/assinaturas sem cópia no Storage)
        for (const { loja_id, backup } of backupsLojas) {
          for (const venda of backup.tabelas.vendas || []) {
            const vendaId = String(venda.id || '').trim();
            const anexos = Array.isArray(venda.anexos) ? venda.anexos : [];
            for (let i = 0; i < anexos.length; i++) {
              const a = anexos[i];
              if (!a || typeof a !== 'object') continue;
              const obj = a as Record<string, unknown>;
              const caminho = typeof obj.caminho === 'string' ? obj.caminho.trim() : '';
              if (caminho && caminhosJaEnfileirados.has(caminho)) continue;

              const url = typeof obj.url === 'string' ? obj.url.trim() : '';
              const match = url.match(/^data:([^;]+);base64,([\s\S]+)$/i);
              if (!match?.[1] || !match?.[2]) continue;

              const tipo = String(obj.tipo || 'anexo').trim();
              const mimeType = match[1].toLowerCase();
              const ext = extensaoDoMime(mimeType);
              const caminhoLogico = caminho || `${loja_id}/${vendaId}/${tipo}-${i}.${ext}`;
              const nomeNoDrive = nomeArquivoAnexoDrive(caminhoLogico);

              resumoAnexos.encontrados += 1;
              if (jaExistentes.has(nomeNoDrive)) {
                resumoAnexos.jaNoDrive += 1;
                continue;
              }

              try {
                const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
                if (buffer.length === 0) continue;
                await enviarArquivoParaPastaDrive({
                  token,
                  folderId: pastaAnexosId,
                  nomeArquivo: nomeNoDrive,
                  mimeType,
                  conteudo: buffer,
                });
                jaExistentes.add(nomeNoDrive);
                resumoAnexos.enviados += 1;
              } catch (errB64) {
                resumoAnexos.falhas += 1;
                console.warn(`[Backup Google Drive] Falha ao enviar anexo inline ${caminhoLogico}:`, errB64);
              }
            }
          }
        }
      } catch (errAnexos) {
        console.warn('[Backup Google Drive] Falha ao sincronizar pasta vendas-anexos:', errAnexos);
      }
    }

    return NextResponse.json(
      {
        ok: falhas.length === 0 && resumoAnexos.falhas === 0,
        data,
        arquivo: upload.name,
        driveFileId: upload.id,
        webViewLink: upload.webViewLink || null,
        bytes: compactado.length,
        lojas: lojas.length,
        lojasExportadas: backupsLojas.length,
        falhas: falhas.length,
        removidos,
        anexos: resumoAnexos,
      },
      { status: falhas.length === 0 && resumoAnexos.falhas === 0 ? 200 : 207 }
    );
  } catch (err: any) {
    console.error('[Backup Google Drive] Falha geral:', err);
    return NextResponse.json(
      { error: err?.message || 'Falha ao executar backup para o Google Drive.' },
      { status: 500 }
    );
  }
}
