create table public.cloud_designs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  snapshot jsonb not null check ((
    jsonb_typeof(snapshot) = 'object'
    and jsonb_typeof(snapshot -> 'schemaVersion') = 'number'
    and jsonb_typeof(snapshot -> 'doc') = 'object'
  ) is true),
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default statement_timestamp()
);

create index cloud_designs_owner_recent_idx on public.cloud_designs (owner_id, updated_at desc);
alter table public.cloud_designs enable row level security;
revoke all on public.cloud_designs from public, anon, authenticated;
grant select, insert (title, snapshot) on public.cloud_designs to authenticated;
create policy "Read own designs"
  on public.cloud_designs for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "Create own designs"
  on public.cloud_designs for insert to authenticated
  with check ((select auth.uid()) = owner_id);

-- Clients have no direct UPDATE grant. Every update compares the revision
-- and owner inside one SQL statement; missing, inaccessible and stale rows
-- all return no result, so the RPC does not expose another user's design.
create function public.update_cloud_design(
  design_id uuid, expected_revision integer, new_title text, new_snapshot jsonb
)
returns table (id uuid, title text, revision integer, updated_at timestamptz)
language sql
security definer
set search_path = ''
as $$
  update public.cloud_designs as design
    set title = new_title,
        snapshot = new_snapshot,
        revision = design.revision + 1,
        updated_at = statement_timestamp()
    where design.id = design_id
      and design.owner_id = (select auth.uid())
      and design.revision = expected_revision
    returning design.id, design.title, design.revision, design.updated_at;
$$;

revoke all on function public.update_cloud_design(uuid, integer, text, jsonb) from public, anon, authenticated;
grant execute on function public.update_cloud_design(uuid, integer, text, jsonb) to authenticated;
