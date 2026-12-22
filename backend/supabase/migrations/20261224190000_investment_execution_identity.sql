-- One external identity belongs to one immutable correction chain, including
-- after reversal. This migration adds no columns to the posted event history.
-- Run the read-only ledger audit before deployment. Serialize the backfill
-- with writers, including direct privileged inserts, until the trigger exists.
begin;
lock table public.investment_events in share row exclusive mode;

create table private.investment_execution_claims (
  family_id uuid not null,
  account_id uuid not null,
  source text not null,
  external_reference text collate "C" not null
    check (external_reference ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$'),
  root_event_id uuid not null,
  primary key (account_id, source, external_reference),
  foreign key (root_event_id,account_id,family_id)
    references public.investment_events(id,account_id,family_id)
);
alter table private.investment_execution_claims enable row level security;
revoke all on private.investment_execution_claims from public,anon,authenticated,service_role;

create trigger immutable_claims before update or delete on private.investment_execution_claims
  for each row execute function private.immutable_investment();

-- A provider must define the complete execution namespace before adding
-- another source. Current manual references are opaque, case-sensitive IDs.
-- A chain can correct an incorrect reference, retaining all earlier claims.
-- DISTINCT collapses repeated uses within one chain only. Any conflict
-- between different roots fails the migration rather than choosing a winner.
with recursive chain(id,root_id) as (
  select id,id from public.investment_events where replaces_event_id is null
  union all
  select e.id,c.root_id from chain c join public.investment_events e on e.replaces_event_id=c.id
)
insert into private.investment_execution_claims
  (family_id,account_id,source,external_reference,root_event_id)
select distinct e.family_id,e.account_id,e.source,e.external_reference,c.root_id
from public.investment_events e left join chain c on c.id=e.id
where e.external_reference is not null;

create function private.claim_investment_execution() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  parent public.investment_events;
  root_id uuid:=new.id;
begin
  if new.event_type='reversal' then
    if new.external_reference is not null or new.replaces_event_id is not null
       or not exists (
         select 1 from public.investment_events e
         where e.id=new.reverses_event_id and e.account_id=new.account_id
           and e.event_type<>'reversal' and e.seq<new.seq and e.trade_date=new.trade_date
       ) then raise exception 'Invalid investment reversal' using errcode='23514'; end if;
    return new;
  end if;

  if new.replaces_event_id is not null then
    select * into parent from public.investment_events where id=new.replaces_event_id;
    if not found or parent.event_type in ('reversal','transfer_in','transfer_out')
       or new.event_type in ('transfer_in','transfer_out')
       or parent.source<>new.source or parent.account_id<>new.account_id
       or (parent.external_reference is not null and new.external_reference is null)
       or not exists (
         select 1 from public.investment_events r where r.reverses_event_id=parent.id
           and r.seq>parent.seq and r.seq<new.seq and r.request=new.request
           and r.created_by_user_id=new.created_by_user_id
       ) then raise exception 'Invalid correction or missing execution reference' using errcode='23514'; end if;

    with recursive ancestors(id,previous) as (
      select parent.id,parent.replaces_event_id
      union all
      select e.id,e.replaces_event_id from ancestors a join public.investment_events e on e.id=a.previous
    )
    select id into strict root_id from ancestors where previous is null;
  end if;

  -- The original RPC uses ->> which would otherwise turn JSON numbers,
  -- booleans and other non-string values into plausible reference strings.
  if (new.request->'event') ? 'reference' and
     jsonb_typeof(new.request->'event'->'reference') is distinct from 'string'
  then raise exception 'Execution reference must be a string' using errcode='22023'; end if;
  if new.external_reference is null then return new; end if;
  if new.external_reference collate "C" !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$'
  then raise exception 'Invalid execution reference' using errcode='22023'; end if;

  -- The primary key arbitrates competing inserts even if a caller did
  -- not acquire the RPC's account lock. Only the original root can reuse it.
  insert into private.investment_execution_claims
    (family_id,account_id,source,external_reference,root_event_id)
  values(new.family_id,new.account_id,new.source,new.external_reference,root_id)
  on conflict (account_id,source,external_reference) do nothing;
  if not found and not exists (
    select 1 from private.investment_execution_claims c
    where c.account_id=new.account_id and c.source=new.source
      and c.external_reference=new.external_reference and c.root_event_id=root_id
  ) then raise exception 'Execution reference already claimed' using errcode='23505'; end if;
  return new;
end;
$$;
revoke execute on function private.claim_investment_execution() from public,anon,authenticated,service_role;
create trigger claim_investment_execution after insert on public.investment_events
  for each row execute function private.claim_investment_execution();

commit;
