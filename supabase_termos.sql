-- =====================================================================
-- CONFIGURAÇÃO DE TERMOS (entrega, manutenção e empréstimo de Chromebook)
-- Execute no "SQL Editor" do Supabase. Pode ser executado mais de uma vez.
-- Cada linha guarda a personalização de um tipo de termo. Enquanto um tipo
-- não for salvo na tela "Configuração de Termos", o sistema usa o modelo padrão.
-- =====================================================================

create table if not exists public.termos_config (
  tipo text primary key check (tipo in ('entrega', 'manutencao', 'emprestimo')),
  config jsonb not null default '{}'::jsonb,
  atualizado_por text,
  updated_at timestamptz not null default now()
);

alter table public.termos_config enable row level security;
drop policy if exists "allow_all_termos_config" on public.termos_config;
create policy "allow_all_termos_config" on public.termos_config
  for all using (true) with check (true);

-- =====================================================================
-- FIM DO SCRIPT
-- =====================================================================
