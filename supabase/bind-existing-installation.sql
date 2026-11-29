-- Existing installations only. Register the current origin and Google file before deploying the new code.
-- This script does not migrate or copy any operational data.
begin;
do $$ begin
 if to_regclass('public.consultor_notifications') is null or to_regclass('public.consultor_sheet_lock') is null then
  raise exception 'Use install-new.sql for a new project';
 end if;
end $$;
create table public.consultor_installation (
 id boolean primary key default true check (id),
 app_origin text not null check (app_origin ~ '^https://[A-Za-z0-9.-]+$'),
 vercel_project_id text not null check (vercel_project_id ~ '^prj_[A-Za-z0-9]+$'),
 google_service_account_email text not null check (google_service_account_email ~ '^[^ @]+@[^ @]+[.]gserviceaccount[.]com$'),
 spreadsheet_digest text not null check (spreadsheet_digest ~ '^[a-f0-9]{64}$')
);
alter table public.consultor_installation enable row level security;
revoke all on public.consultor_installation from public,anon,authenticated,service_role;
grant select on public.consultor_installation to service_role;
insert into public.consultor_installation(app_origin,vercel_project_id,google_service_account_email,spreadsheet_digest)
values ('__APP_ORIGIN__','__VERCEL_PROJECT_ID__','__GOOGLE_SERVICE_ACCOUNT_EMAIL__','__SPREADSHEET_SHA256__');

revoke execute on function public.consultor_acquire_sheet_lock(uuid),public.consultor_mark_sheet_write(uuid),public.consultor_release_sheet_lock(uuid) from public,anon,authenticated;
grant execute on function public.consultor_acquire_sheet_lock(uuid),public.consultor_mark_sheet_write(uuid),public.consultor_release_sheet_lock(uuid) to service_role;
commit;
