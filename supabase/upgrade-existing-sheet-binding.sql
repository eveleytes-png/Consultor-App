-- Upgrade a compatible fixed-ID installation after a verified backup.
-- Replace __LEGACY_SHEET_ID__ with that installation's current ID.
begin;
alter table public.consultor_installation add column installation_id uuid not null unique default gen_random_uuid();
lock table public.consultor_sheet_lock in share row exclusive mode;
do $$ begin
 if exists(select 1 from public.consultor_sheet_lock where writing or expires_at>now())
 or exists(select 1 from public.consultor_notifications where state ? 'portfolioWrite') then
  raise exception 'Wait until the current sheet operation is verified';
 end if;
 if not exists(select 1 from public.consultor_installation where id and
  spreadsheet_digest=encode(sha256(convert_to('__LEGACY_SHEET_ID__','UTF8')),'hex')) then
  raise exception 'The sheet does not match the existing installation';
 end if;
end $$;

create table public.consultor_sheet_binding (
 id boolean primary key default true check (id),
 spreadsheet_id text not null check (spreadsheet_id ~ '^[A-Za-z0-9_-]+$'),
 title text not null,
 tabs jsonb not null default '{}'::jsonb,
 version uuid not null default gen_random_uuid()
);
alter table public.consultor_sheet_binding enable row level security;
revoke all on public.consultor_sheet_binding from public,anon,authenticated,service_role;
grant select on public.consultor_sheet_binding to service_role;

create table public.consultor_sheet_binding_history (
 version uuid primary key, spreadsheet_id text not null, title text not null,
 archived_at timestamptz not null default now(), pending_changes jsonb not null, assignments jsonb not null
);
alter table public.consultor_sheet_binding_history enable row level security;
revoke all on public.consultor_sheet_binding_history from public,anon,authenticated,service_role;
grant select on public.consultor_sheet_binding_history to service_role;

create function public.consultor_bind_sheet(new_sheet text,new_title text,expected_version uuid,
 lock_owner uuid,consultant text,new_tabs jsonb default '{}'::jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare previous public.consultor_sheet_binding%rowtype;
 next_version uuid;
begin
 perform 1 from public.consultor_sheet_lock where resource='BaseApp' and owner=lock_owner
  and not writing and expires_at>now() for update;
 if not found then raise exception 'Sheet lock expired' using errcode='40001'; end if;
 select * into previous from public.consultor_sheet_binding where id for update;
 if previous.version is distinct from expected_version then
  raise exception 'Sheet binding changed' using errcode='40001';
 end if;
 if previous.spreadsheet_id=new_sheet and previous.tabs=new_tabs then return previous.version; end if;
 if previous.version is not null then
  insert into public.consultor_sheet_binding_history(version,spreadsheet_id,title,pending_changes,assignments)
  values(previous.version,previous.spreadsheet_id,previous.title,
   coalesce((select state->'pendingChanges' from public.consultor_notifications where owner=consultant),'[]'::jsonb),
   coalesce((select data->'assignments' from public.consultor_shared_state where id='demo'),'[]'::jsonb));
 end if;
 insert into public.consultor_sheet_binding(id,spreadsheet_id,title,tabs)
 values (true,new_sheet,new_title,new_tabs) on conflict (id) do update
 set spreadsheet_id=excluded.spreadsheet_id,title=excluded.title,tabs=excluded.tabs,version=excluded.version
 returning version into next_version;
 update public.consultor_notifications
 set revision=revision+1,state=(state - array['sourceRows','sourceVersion','sourceAt','pendingChanges','portfolioLegacyPending',
  'portfolioReview','reviewBindingVersion','portfolioReviewError','portfolioCheckedAt','portfolioBackupError','portfolioWrite','lastError','testDelivery'])
  || '{"jobs":{}}'::jsonb
 where owner=consultant;
 if previous.version is not null then
  update public.consultor_shared_state set revision=revision+1,
   data=data || '{"assignments":[]}'::jsonb where id='demo';
 end if;
 return next_version;
end $$;
revoke all on function public.consultor_bind_sheet(text,text,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.consultor_bind_sheet(text,text,uuid,uuid,text,jsonb) to service_role;

insert into public.consultor_sheet_binding(spreadsheet_id,title) values ('__LEGACY_SHEET_ID__','Base Consultor App');
update public.consultor_notifications
set revision=revision+1,state=state||jsonb_build_object('reviewBindingVersion',(select version from public.consultor_sheet_binding where id))
where state->'portfolioReview'='true'::jsonb;
commit;
