import { createSign } from 'node:crypto';

export const PREFIXO_ARQUIVO_GDRIVE = 'phonecenter-supabase-backup-';
export const SUFIXO_ARQUIVO_GDRIVE = '.json.gz';
export const DIAS_RETENCAO_GDRIVE_PADRAO = 30;
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export type ConfigGoogleDriveBackup =
  | {
      modo: 'service_account';
      clientEmail: string;
      privateKey: string;
      folderId?: string;
      retencaoDias: number;
    }
  | {
      modo: 'oauth_refresh';
      clientId: string;
      clientSecret: string;
      refreshToken: string;
      folderId?: string;
      retencaoDias: number;
    };

export interface ArquivoDriveItem {
  id: string;
  name: string;
  createdTime?: string;
  size?: string;
}

export interface ResultadoUploadDrive {
  id: string;
  name: string;
  webViewLink?: string;
  size?: number;
}

export function nomeArquivoBackupDrive(dataYYYYMMDD: string): string {
  const limpa = String(dataYYYYMMDD || '').trim();
  return `${PREFIXO_ARQUIVO_GDRIVE}${limpa}${SUFIXO_ARQUIVO_GDRIVE}`;
}

export function arquivosBackupDriveExpirados(
  arquivos: ArquivoDriveItem[],
  dataReferenciaYYYYMMDD: string,
  retencaoDias: number = DIAS_RETENCAO_GDRIVE_PADRAO
): ArquivoDriveItem[] {
  const dias = Math.max(1, Math.min(365, Math.floor(retencaoDias || DIAS_RETENCAO_GDRIVE_PADRAO)));
  const ref = new Date(`${dataReferenciaYYYYMMDD}T12:00:00Z`);
  if (Number.isNaN(ref.getTime())) return [];
  const limiteMs = ref.getTime() - dias * 24 * 60 * 60 * 1000;
  const regex = new RegExp(`^${PREFIXO_ARQUIVO_GDRIVE}(\\d{4}-\\d{2}-\\d{2})${SUFIXO_ARQUIVO_GDRIVE.replace(/\./g, '\\.')}$`);

  return arquivos.filter((arq) => {
    const match = String(arq.name || '').match(regex);
    if (!match?.[1]) return false;
    const dt = new Date(`${match[1]}T12:00:00Z`);
    return !Number.isNaN(dt.getTime()) && dt.getTime() < limiteMs;
  });
}

/**
 * Lê a configuração do Google Drive das variáveis de ambiente.
 * Prioriza OAuth2 Refresh Token (ideal para Google Drive pessoal) e aceita Service Account JSON.
 */
export function lerConfigGoogleDriveEnv(env: Record<string, string | undefined> = process.env): ConfigGoogleDriveBackup | null {
  const folderId = env.GOOGLE_DRIVE_BACKUP_FOLDER_ID?.trim() || undefined;
  const retencaoRaw = Number(env.GOOGLE_DRIVE_RETENCAO_DIAS || DIAS_RETENCAO_GDRIVE_PADRAO);
  const retencaoDias = Number.isFinite(retencaoRaw) && retencaoRaw >= 1 ? Math.min(365, Math.floor(retencaoRaw)) : DIAS_RETENCAO_GDRIVE_PADRAO;

  const clientId = env.GOOGLE_DRIVE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
  const refreshToken = env.GOOGLE_DRIVE_REFRESH_TOKEN?.trim();
  if (clientId && clientSecret && refreshToken) {
    return { modo: 'oauth_refresh', clientId, clientSecret, refreshToken, folderId, retencaoDias };
  }

  const saRaw = env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON?.trim();
  if (saRaw) {
    try {
      const json = JSON.parse(saRaw) as { client_email?: string; private_key?: string };
      const clientEmail = json.client_email?.trim();
      const privateKey = json.private_key?.replace(/\\n/g, '\n').trim();
      if (clientEmail && privateKey) {
        return { modo: 'service_account', clientEmail, privateKey, folderId, retencaoDias };
      }
    } catch {
      throw new Error('GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON não é um JSON válido.');
    }
  }

  return null;
}

function base64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function obterAccessToken(config: ConfigGoogleDriveBackup, fetchImpl: typeof fetch = fetch): Promise<string> {
  let body: URLSearchParams;

  if (config.modo === 'oauth_refresh') {
    body = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
      grant_type: 'refresh_token',
    });
  } else {
    const agoraSeg = Math.floor(Date.now() / 1000);
    const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = base64Url(
      JSON.stringify({
        iss: config.clientEmail,
        scope: DRIVE_SCOPE,
        aud: TOKEN_URL,
        iat: agoraSeg,
        exp: agoraSeg + 3600,
      })
    );
    const sign = createSign('RSA-SHA256');
    sign.update(`${header}.${payload}`);
    sign.end();
    const signature = base64Url(sign.sign(config.privateKey));
    body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${payload}.${signature}`,
    });
  }

  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    const texto = await res.text().catch(() => '');
    throw new Error(`Falha ao autenticar no Google Drive (HTTP ${res.status}): ${texto.slice(0, 180)}`);
  }

  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) {
    throw new Error('Google OAuth não retornou access_token.');
  }
  return json.access_token;
}

export function montarCorpoMultipartDrive(params: {
  nomeArquivo: string;
  mimeType: string;
  conteudo: Buffer;
  folderId?: string;
  boundary?: string;
}): { body: Buffer; contentType: string } {
  const boundary = params.boundary || `phonecenter_backup_${Date.now().toString(16)}`;
  const metadata: Record<string, unknown> = {
    name: params.nomeArquivo,
    mimeType: params.mimeType,
    ...(params.folderId ? { parents: [params.folderId] } : {}),
  };

  const parteMeta = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    'utf8'
  );
  const parteArquivoCabecalho = Buffer.from(
    `--${boundary}\r\nContent-Type: ${params.mimeType}\r\n\r\n`,
    'utf8'
  );
  const fim = Buffer.from(`\r\n--${boundary}--`, 'utf8');

  return {
    body: Buffer.concat([parteMeta, parteArquivoCabecalho, params.conteudo, fim]),
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

export async function obterAccessTokenGoogleDrive(
  config: ConfigGoogleDriveBackup,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  return obterAccessToken(config, fetchImpl);
}

export function nomeArquivoAnexoDrive(caminhoStorage: string): string {
  return String(caminhoStorage || '')
    .replace(/^\/+/, '')
    .replace(/[\\/:*?"<>|]+/g, '__')
    .slice(0, 240);
}

export async function garantirPastaDrive(params: {
  token: string;
  nomePasta: string;
  parentId?: string;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const fetchImpl = params.fetchImpl || fetch;
  const nomeSeguro = params.nomePasta.replace(/'/g, "\\'");
  const qPartes = [
    `name = '${nomeSeguro}'`,
    `mimeType = 'application/vnd.google-apps.folder'`,
    'trashed = false',
    ...(params.parentId ? [`'${params.parentId.replace(/'/g, '')}' in parents`] : []),
  ];

  const listUrl = new URL('https://www.googleapis.com/drive/v3/files');
  listUrl.searchParams.set('q', qPartes.join(' and '));
  listUrl.searchParams.set('fields', 'files(id,name)');
  listUrl.searchParams.set('pageSize', '10');
  listUrl.searchParams.set('supportsAllDrives', 'true');
  listUrl.searchParams.set('includeItemsFromAllDrives', 'true');

  const listRes = await fetchImpl(listUrl.toString(), {
    headers: { Authorization: `Bearer ${params.token}` },
  });
  if (listRes.ok) {
    const listJson = (await listRes.json()) as { files?: Array<{ id: string; name: string }> };
    if (listJson.files?.[0]?.id) {
      return listJson.files[0].id;
    }
  }

  const createRes = await fetchImpl(
    'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: params.nomePasta,
        mimeType: 'application/vnd.google-apps.folder',
        ...(params.parentId ? { parents: [params.parentId] } : {}),
      }),
    }
  );
  if (!createRes.ok) {
    const txt = await createRes.text().catch(() => '');
    throw new Error(`Falha ao criar pasta "${params.nomePasta}" no Google Drive (HTTP ${createRes.status}): ${txt.slice(0, 180)}`);
  }
  const criada = (await createRes.json()) as { id: string };
  return criada.id;
}

export async function listarNomesNaPastaDrive(params: {
  token: string;
  folderId: string;
  fetchImpl?: typeof fetch;
}): Promise<Set<string>> {
  const fetchImpl = params.fetchImpl || fetch;
  const nomes = new Set<string>();
  let pageToken: string | undefined;

  do {
    const listUrl = new URL('https://www.googleapis.com/drive/v3/files');
    listUrl.searchParams.set('q', `'${params.folderId.replace(/'/g, '')}' in parents and trashed = false`);
    listUrl.searchParams.set('fields', 'nextPageToken,files(name)');
    listUrl.searchParams.set('pageSize', '1000');
    listUrl.searchParams.set('supportsAllDrives', 'true');
    listUrl.searchParams.set('includeItemsFromAllDrives', 'true');
    if (pageToken) listUrl.searchParams.set('pageToken', pageToken);

    const res = await fetchImpl(listUrl.toString(), {
      headers: { Authorization: `Bearer ${params.token}` },
    });
    if (!res.ok) break;
    const json = (await res.json()) as { nextPageToken?: string; files?: Array<{ name?: string }> };
    for (const f of json.files || []) {
      if (f.name) nomes.add(f.name);
    }
    pageToken = json.nextPageToken;
  } while (pageToken);

  return nomes;
}

export async function enviarArquivoParaPastaDrive(params: {
  token: string;
  folderId: string;
  nomeArquivo: string;
  mimeType: string;
  conteudo: Buffer;
  fetchImpl?: typeof fetch;
}): Promise<ResultadoUploadDrive> {
  const fetchImpl = params.fetchImpl || fetch;
  const { body, contentType } = montarCorpoMultipartDrive({
    nomeArquivo: params.nomeArquivo,
    mimeType: params.mimeType,
    conteudo: params.conteudo,
    folderId: params.folderId,
  });

  const uploadRes = await fetchImpl(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.token}`,
        'Content-Type': contentType,
      },
      body: new Uint8Array(body),
    }
  );

  if (!uploadRes.ok) {
    const errTxt = await uploadRes.text().catch(() => '');
    throw new Error(`Falha ao enviar "${params.nomeArquivo}" ao Drive (HTTP ${uploadRes.status}): ${errTxt.slice(0, 180)}`);
  }

  const uploadJson = (await uploadRes.json()) as { id: string; name: string; webViewLink?: string; size?: string };
  return {
    id: uploadJson.id,
    name: uploadJson.name,
    webViewLink: uploadJson.webViewLink,
    size: uploadJson.size ? Number(uploadJson.size) : params.conteudo.length,
  };
}

export async function enviarBackupParaGoogleDrive(params: {
  config: ConfigGoogleDriveBackup;
  token?: string;
  nomeArquivo: string;
  conteudo: Buffer;
  mimeType?: string;
  dataReferenciaYYYYMMDD?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ upload: ResultadoUploadDrive; removidos: string[] }> {
  const fetchImpl = params.fetchImpl || fetch;
  const mimeType = params.mimeType || 'application/gzip';
  const token = params.token || (await obterAccessToken(params.config, fetchImpl));

  const { body, contentType } = montarCorpoMultipartDrive({
    nomeArquivo: params.nomeArquivo,
    mimeType,
    conteudo: params.conteudo,
    folderId: params.config.folderId,
  });

  const uploadRes = await fetchImpl(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': contentType,
      },
      body: new Uint8Array(body),
    }
  );

  if (!uploadRes.ok) {
    const errTxt = await uploadRes.text().catch(() => '');
    throw new Error(`Falha ao enviar backup para o Google Drive (HTTP ${uploadRes.status}): ${errTxt.slice(0, 220)}`);
  }

  const uploadJson = (await uploadRes.json()) as { id: string; name: string; webViewLink?: string; size?: string };
  const removidos: string[] = [];

  // Limpeza automática dos backups expirados na mesma pasta (best-effort)
  if (params.dataReferenciaYYYYMMDD) {
    try {
      const qPartes = [
        `name contains '${PREFIXO_ARQUIVO_GDRIVE}'`,
        'trashed = false',
        ...(params.config.folderId ? [`'${params.config.folderId.replace(/'/g, '')}' in parents`] : []),
      ];
      const listUrl = new URL('https://www.googleapis.com/drive/v3/files');
      listUrl.searchParams.set('q', qPartes.join(' and '));
      listUrl.searchParams.set('fields', 'files(id,name,createdTime,size)');
      listUrl.searchParams.set('pageSize', '200');
      listUrl.searchParams.set('supportsAllDrives', 'true');
      listUrl.searchParams.set('includeItemsFromAllDrives', 'true');

      const listRes = await fetchImpl(listUrl.toString(), {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (listRes.ok) {
        const listJson = (await listRes.json()) as { files?: ArquivoDriveItem[] };
        const expirados = arquivosBackupDriveExpirados(
          listJson.files || [],
          params.dataReferenciaYYYYMMDD,
          params.config.retencaoDias
        );
        for (const arq of expirados) {
          if (arq.id === uploadJson.id) continue;
          const delRes = await fetchImpl(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(arq.id)}?supportsAllDrives=true`,
            {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${token}` },
            }
          );
          if (delRes.ok) removidos.push(arq.name);
        }
      }
    } catch {
      // retenção é best-effort; o backup novo já foi salvo
    }
  }

  return {
    upload: {
      id: uploadJson.id,
      name: uploadJson.name,
      webViewLink: uploadJson.webViewLink,
      size: uploadJson.size ? Number(uploadJson.size) : params.conteudo.length,
    },
    removidos,
  };
}
