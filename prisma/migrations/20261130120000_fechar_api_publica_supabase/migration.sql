-- Fecha a API pública do Supabase (PostgREST) sobre as tabelas do ERP.
-- Antes: 445 de 446 tabelas sem RLS e os papéis anon/authenticated com
-- SELECT/INSERT/UPDATE/DELETE/TRUNCATE em todas — qualquer pessoa com a chave
-- publicável lia e gravava o banco inteiro pela API REST.
-- O ERP não usa esses papéis: o Prisma conecta como `postgres` (BYPASSRLS).
-- Ficam de fora as peças do app manga-web (manga_web_accounts + funções RPC
-- SECURITY DEFINER), que usam a chave pública de propósito.
-- Idempotente; no banco local (sem os papéis do Supabase) só liga o RLS.

DO $$
DECLARE r record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    FOR r IN
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm') AND c.relname <> 'manga_web_accounts'
    LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', r.relname);
    END LOOP;
    EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated';
    -- Tabelas/sequências criadas depois (migrations do Prisma rodam como postgres) já nascem fechadas.
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated';
  END IF;
END $$;

-- RLS ligado (sem políticas) em todas as tabelas: segunda barreira caso algum
-- GRANT volte. O dono/postgres (BYPASSRLS) não é afetado.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.relname);
  END LOOP;
END $$;
