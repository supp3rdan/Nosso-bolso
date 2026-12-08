-- =====================================================================
-- Anexos no Storage seguem a privacidade das dívidas (ver 000600):
-- só quem está envolvido na dívida lê ou envia arquivos dela.
-- Caminho: <family_id>/<debt_id>/<arquivo>
-- (Depende do esquema "storage" do Supabase; os testes locais a ignoram.)
-- =====================================================================
drop policy if exists "membros leem anexos da família" on storage.objects;
drop policy if exists "membros enviam anexos para a família" on storage.objects;

create policy "envolvidos leem anexos da dívida" on storage.objects for select to authenticated
  using (bucket_id = 'debt-attachments'
         and public.is_debt_involved(((storage.foldername(name))[2])::uuid));

create policy "envolvidos enviam anexos da dívida" on storage.objects for insert to authenticated
  with check (bucket_id = 'debt-attachments'
              and public.is_debt_involved(((storage.foldername(name))[2])::uuid)
              and exists (select 1 from public.debts d
                          where d.id = ((storage.foldername(name))[2])::uuid
                            and d.family_id = ((storage.foldername(name))[1])::uuid));
