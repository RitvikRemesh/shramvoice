create table if not exists public.wage_records (
  user_id uuid not null references auth.users (id) on delete cascade,
  record_id text not null,
  date date not null,
  hours numeric(8, 2) not null check (hours > 0),
  base_wage numeric(12, 2) not null check (base_wage >= 0),
  overtime_hours numeric(8, 2) not null default 0 check (overtime_hours >= 0),
  overtime_pay numeric(12, 2) not null default 0 check (overtime_pay >= 0),
  earned numeric(12, 2) not null check (earned >= 0),
  paid numeric(12, 2) not null check (paid >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, record_id)
);

alter table public.wage_records enable row level security;

drop policy if exists "Users manage their own wage records" on public.wage_records;
create policy "Users manage their own wage records"
  on public.wage_records
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete on public.wage_records to authenticated;

create or replace function public.set_wage_record_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_wage_record_updated_at on public.wage_records;
create trigger set_wage_record_updated_at
  before update on public.wage_records
  for each row
  execute function public.set_wage_record_updated_at();
