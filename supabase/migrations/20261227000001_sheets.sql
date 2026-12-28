alter table public.plans add column monthly_sheets integer not null default 5;

create table public.sheets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  work_id uuid not null,
  title text not null check (char_length(title) between 1 and 200),
  composers jsonb not null,
  source_identifier text not null,
  source_url text not null,
  source_license text not null,
  source_creator text,
  settings jsonb not null default '{}'::jsonb,
  notes jsonb,
  score jsonb,
  tempo numeric(6, 2),
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'completed', 'failed')),
  stage text,
  progress smallint not null default 0 check (progress between 0 and 100),
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index sheets_user_created_idx on public.sheets (user_id, created_at desc);

alter table public.sheets enable row level security;
create policy sheets_select_own on public.sheets for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.sheets from anon, authenticated;
grant select on public.sheets to authenticated;

create table public.sheet_usage (
  user_id uuid not null references public.profiles (id) on delete cascade,
  period_start date not null,
  used integer not null default 0 check (used >= 0),
  primary key (user_id, period_start)
);

alter table public.sheet_usage enable row level security;
revoke all on public.sheet_usage from anon, authenticated;

-- Counted apart from the sheets table so that deleting a sheet does not give the allowance back.
create function public.reserve_sheet(
  p_user uuid, p_work uuid, p_title text, p_composers jsonb, p_identifier text,
  p_url text, p_license text, p_creator text, p_settings jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_limit integer;
  v_period date := public.current_period_start();
  v_used integer;
  v_id uuid;
begin
  select pl.monthly_sheets into v_limit
  from public.profiles pr join public.plans pl on pl.id = pr.plan_id
  where pr.id = p_user;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;

  insert into public.sheet_usage (user_id, period_start) values (p_user, v_period)
  on conflict (user_id, period_start) do nothing;

  select used into v_used from public.sheet_usage
  where user_id = p_user and period_start = v_period for update;

  if v_used >= v_limit then
    raise exception 'sheet_quota_exceeded' using errcode = 'P0004';
  end if;
  if exists (select 1 from public.sheets where user_id = p_user and status in ('queued', 'processing')) then
    raise exception 'sheet_in_progress' using errcode = 'P0003';
  end if;

  insert into public.sheets
    (user_id, work_id, title, composers, source_identifier, source_url, source_license, source_creator, settings)
  values (p_user, p_work, p_title, p_composers, p_identifier, p_url, p_license, p_creator, p_settings)
  returning id into v_id;

  update public.sheet_usage set used = used + 1 where user_id = p_user and period_start = v_period;

  return v_id;
end;
$$;

create function public.finish_sheet(p_sheet uuid, p_status text, p_error text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_sheet public.sheets;
begin
  select * into v_sheet from public.sheets where id = p_sheet for update;
  if not found or v_sheet.status in ('completed', 'failed') then
    return;
  end if;

  update public.sheets
  set status = p_status,
      error = left(p_error, 500),
      progress = case when p_status = 'completed' then 100 else progress end,
      updated_at = now()
  where id = p_sheet;

  if p_status = 'failed' then
    update public.sheet_usage
    set used = greatest(used - 1, 0)
    where user_id = v_sheet.user_id
      and period_start = (date_trunc('month', v_sheet.created_at at time zone 'utc'))::date;
  end if;
end;
$$;

revoke all on function public.reserve_sheet(uuid, uuid, text, jsonb, text, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.finish_sheet(uuid, text, text) from public, anon, authenticated;
