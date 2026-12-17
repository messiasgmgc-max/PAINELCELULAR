insert into storage.buckets(id,name,public) values ('backups','backups',false)
on conflict(id) do update set public=false;
drop policy if exists "Snapshots de backup: leitura da propria loja" on storage.objects;
create policy "Backups exclusivos do servidor" on storage.objects as restrictive
for all to anon,authenticated using(bucket_id <> 'backups') with check(bucket_id <> 'backups');
