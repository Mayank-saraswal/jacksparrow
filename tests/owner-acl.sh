# Sourced by owner-local.sh for a fresh disposable Postgres 17 cluster only.
test "$(psql -X -Atc "show data_directory")" = "$dir/data"
fixture_sql(){ psql -X -v ON_ERROR_STOP=1 -qc "$1" ; }
reject_boot(){
 if bootstrap >"$dir/negative" 2>&1;then exit 1;fi
 grep -q "Unexpected dependencies" "$dir/negative"
 test "$(psql -X -Atc "select count(*) from pg_class where relnamespace='public'::regnamespace")" = 0
}
fixture_sql 'CREATE ROLE cloud_admin; CREATE ROLE neon_superuser; CREATE ROLE other_fixture'
seq='ALTER DEFAULT PRIVILEGES FOR ROLE cloud_admin IN SCHEMA public GRANT SELECT,UPDATE,USAGE ON SEQUENCES TO neon_superuser WITH GRANT OPTION'
rel='ALTER DEFAULT PRIVILEGES FOR ROLE cloud_admin IN SCHEMA public GRANT INSERT,SELECT,UPDATE,DELETE,TRUNCATE,MAINTAIN ON TABLES TO neon_superuser WITH GRANT OPTION'
fixture_sql "$seq"
reject_boot
fixture_sql "$rel; ALTER DEFAULT PRIVILEGES FOR ROLE cloud_admin IN SCHEMA public REVOKE GRANT OPTION FOR MAINTAIN ON TABLES FROM neon_superuser"
reject_boot
fixture_sql "$rel; ALTER DEFAULT PRIVILEGES FOR ROLE cloud_admin IN SCHEMA public GRANT SELECT ON TABLES TO other_fixture"
reject_boot
fixture_sql 'ALTER DEFAULT PRIVILEGES FOR ROLE cloud_admin IN SCHEMA public REVOKE SELECT ON TABLES FROM other_fixture; ALTER DEFAULT PRIVILEGES FOR ROLE other_fixture IN SCHEMA public GRANT SELECT ON TABLES TO neon_superuser'
reject_boot
fixture_sql 'ALTER DEFAULT PRIVILEGES FOR ROLE other_fixture IN SCHEMA public REVOKE SELECT ON TABLES FROM neon_superuser; CREATE TYPE public.unexpected AS ENUM ($$synthetic$$)'
reject_boot
fixture_sql 'DROP TYPE public.unexpected'
echo 'Partial, changed grant, extra grantee, other role and unrelated schema dependency all refused before DDL.'
