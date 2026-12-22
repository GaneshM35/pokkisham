-- Compare the entire reservation set against immutable source events.
with recursive chain(id,root_event_id) as (
  select id,id from public.investment_events where replaces_event_id is null
  union all
  select e.id,c.root_event_id from public.investment_events e join chain c on e.replaces_event_id=c.id
),
expected as (
  select distinct e.account_id,e.source,e.external_reference collate "C" as external_reference,c.root_event_id
  from public.investment_events e join chain c on c.id=e.id where e.external_reference is not null
)
select (select count(*)::int from private.investment_execution_claims) claims,
  count(*)::int as failures from expected e full join private.investment_execution_claims c
  using(account_id,source,external_reference,root_event_id)
  where e.account_id is null or c.account_id is null;
