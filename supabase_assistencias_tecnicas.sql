-- =====================================================================
-- ASSISTÊNCIAS TÉCNICAS
-- Execute no "SQL Editor" do Supabase DEPOIS do supabase_chromebook.sql.
-- Cria o cadastro de assistências técnicas e liga cada manutenção de
-- Chromebook a uma delas (campo opcional). Pode ser executado mais de uma vez.
-- =====================================================================

create table if not exists public.assistencias_tecnicas (
  id bigint generated always as identity primary key,
  nome text not null,
  cnpj text,
  contato text,
  telefone text,
  email text,
  cidade text,
  observacao text,
  status text not null default 'ativo' check (status in ('ativo', 'inativo')),
  created_at timestamptz not null default now()
);

-- Cada manutenção pode indicar para qual assistência o Chromebook foi enviado.
-- Se a assistência for excluída, a manutenção fica "sem assistência".
alter table public.manutencoes
  add column if not exists assistencia_id bigint
  references public.assistencias_tecnicas (id) on delete set null;

create index if not exists idx_manutencoes_assistencia on public.manutencoes (assistencia_id);

-- Segurança: mesmo padrão das demais tabelas do sistema
alter table public.assistencias_tecnicas enable row level security;
drop policy if exists "allow_all_assistencias_tecnicas" on public.assistencias_tecnicas;
create policy "allow_all_assistencias_tecnicas" on public.assistencias_tecnicas
  for all using (true) with check (true);

-- Auditoria: registra inclusões, alterações e exclusões (se o script de
-- auditoria já tiver sido executado)
do $$
begin
  if to_regprocedure('public.registrar_auditoria()') is not null then
    drop trigger if exists trg_auditoria on public.assistencias_tecnicas;
    create trigger trg_auditoria after insert or update or delete on public.assistencias_tecnicas
      for each row execute function public.registrar_auditoria();
  end if;
end $$;

-- =====================================================================
-- FIM DO SCRIPT
-- =====================================================================
