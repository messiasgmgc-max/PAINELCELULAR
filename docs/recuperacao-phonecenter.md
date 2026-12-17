# Recuperação do Phone Center

A exportação em **Configurações → Backup** cobre registros comerciais da loja. O backup de recuperação também precisa dos arquivos do Storage, usuários e configurações de autenticação, integrações, serviços da VPS e segredos. Trate todos esses arquivos como dados pessoais e credenciais de produção.

| Componente | Cópia e verificação |
| --- | --- |
| Supabase Postgres e Auth | Conferir backups gerenciados e ativar PITR se disponível. Manter também dump lógico diário criptografado fora do projeto. Restaurar para projeto isolado e testar login, permissões, estoque e vendas. |
| Supabase Storage | Copiar todos os buckets pelo endpoint S3. Preservar nomes de objetos. Conferir o catálogo, os arquivos e os downloads assinados no ensaio. |
| Coolify | Fazer backup externo do banco do Coolify e guardar configuração de deploy, DNS, versão das imagens e segredos em cofre separado. Testar em VPS limpa. |
| Evolution | Copiar o banco e os volumes persistentes da instância, incluindo sessão e configuração de webhook. Testar em ambiente com saída de mensagens bloqueada. Prever novo pareamento quando o WhatsApp invalidar a sessão. |
| GitHub e apps | Guardar um espelho do repositório, os artefatos publicados e a configuração de compilação. Manter chaves de assinatura em cofre com recuperação testada. |

## Cópia externa do Supabase

O script `infra/backup/snapshot.sh` usa cliente PostgreSQL compatível com o servidor, rclone e restic. Configure a conexão direta ou o pooler em modo de sessão via `PGSERVICE`. Guarde as credenciais em arquivos protegidos. Configure o remoto S3 da origem com acesso a todos os buckets e um repositório restic com acesso separado da VPS e do Supabase. Use staging em disco criptografado e monitore espaço, especialmente porque a cópia preserva objetos removidos na origem.

Inicialize o repositório, execute o script, valide a presença do primeiro snapshot e restaure uma amostra fora de produção antes de agendar. Use um destino com versionamento ou retenção protegida. Mantenha a chave de recuperação em local separado e monitore diariamente a idade do último snapshot e o código de saída do agendamento. Rode `restic check` periodicamente e ensaie a recuperação mensalmente.

## Ordem de recuperação

1. Pause consumidores e notificações do ambiente recuperado. Prepare um Supabase e uma VPS isolados.
2. Restaure o banco e os arquivos a partir de cópias compatíveis. Em projeto gerenciado, siga o procedimento de migração do Supabase para os schemas gerenciados. Valide Auth, RLS, vínculos, assinaturas e anexos com duas lojas de teste.
3. Restaure configurações do Coolify, segredos e Evolution. Confirme domínio, webhook autenticado e estado da sessão.
4. Valide o painel contra o ambiente recuperado. Conte registros por loja, compare anexos e faça uma venda de teste com as saídas externas desligadas.
5. Só depois de aprovar o ensaio, redirecione DNS e reative os serviços. Registre a hora do último dado recuperado e o tempo total de recuperação.

Meta inicial sugerida de perda máxima de 24 horas para cópias externas diárias e tempo de recuperação de 4 horas, ambos sujeitos a ensaio real. PITR pode reduzir a perda no Postgres. Os arquivos do Storage e as sessões da Evolution precisam de frequência e monitoramento próprios.

Referência de restauração gerenciada. [Backups do Supabase](https://supabase.com/docs/guides/platform/backups)
