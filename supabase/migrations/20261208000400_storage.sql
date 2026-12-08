-- =====================================================================
-- Supabase Storage: anexos de dívidas (bucket privado)
-- Caminho dos arquivos: <family_id>/<debt_id>/<nome-do-arquivo>
-- (Esta migração depende do esquema "storage" do Supabase; os testes locais
--  com Postgres embutido a ignoram.)
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('debt-attachments', 'debt-attachments', false, 10485760,
        array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy "membros leem anexos da família" on storage.objects for select to authenticated
  using (bucket_id = 'debt-attachments'
         and public.is_family_member(((storage.foldername(name))[1])::uuid));

create policy "membros enviam anexos para a família" on storage.objects for insert to authenticated
  with check (bucket_id = 'debt-attachments'
              and public.is_family_member(((storage.foldername(name))[1])::uuid)
              and exists (select 1 from public.debts d
                          where d.id = ((storage.foldername(name))[2])::uuid
                            and d.family_id = ((storage.foldername(name))[1])::uuid));
-- Sem políticas de update/delete: anexos são parte do histórico.
