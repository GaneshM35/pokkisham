-- Aggregate-only development audit. Run under a read-only transaction with
-- administrative visibility. The same query works before and after 6A.9.
with recursive
events as (
  select e.*, e.request->'event' as body, r.id as cancelled_by
  from public.investment_events e left join public.investment_events r on r.reverses_event_id=e.id
),
chains(id,root_id) as (
  select id,id from events where replaces_event_id is null
  union all
  select e.id,c.root_id from chains c join events e on e.replaces_event_id=c.id
),
active as (
  select * from events where cancelled_by is null and event_type<>'reversal'
),
facts as (
  select e.*,a.account_currency,
    l.holding_id,l.quantity_delta as units,l.amount as gross,l.carried_basis as carried,
    cash.amount as cash,
    coalesce((select sum(c.amount) from public.investment_event_charges c where c.event_id=e.id),0) fees,
    (select count(*) from public.investment_event_lines x where x.event_id=e.id and x.line_kind='cash') cash_count,
    (select count(*) from public.investment_event_lines x where x.event_id=e.id and x.line_kind='security') security_count
  from active e join public.investment_accounts a on a.id=e.account_id
  left join public.investment_event_lines l on l.event_id=e.id and l.line_kind='security'
  left join public.investment_event_lines cash on cash.event_id=e.id and cash.line_kind='cash'
),
steps as (
  select f.*,
    sum(coalesce(cash,0)) over(partition by account_id order by trade_date,seq) cash_balance,
    sum(units) over(partition by holding_id order by trade_date,seq) balance,
    row_number() over(partition by holding_id order by trade_date,seq) n
  from facts f
),
-- Independently derive WAC from signed legs. A null basis propagates until flat.
wac(holding_id,n,quantity,cost) as (
  select h.id,0::bigint,0::numeric,0::numeric from public.investment_holdings h
  union all
  select w.holding_id,s.n,s.balance,
    case when s.balance=0 then 0
      when s.event_type='opening_position' then case when s.cost_status='known' then s.gross end
      when s.event_type='dividend' then w.cost+s.gross when s.event_type in ('split','bonus') then w.cost when s.event_type in ('buy','rights') then w.cost-s.cash
      when s.event_type='transfer_in' then w.cost+s.carried
      else (w.cost*s.balance)::numeric(100,50)/nullif(w.quantity,0) end
  from wac w join steps s on s.holding_id=w.holding_id and s.n=w.n+1
),
remaining as materialized (
  select w.*,private.transfer_basis(w.holding_id,w.quantity) as replay from wac w
  where w.quantity>0 and not exists(select 1 from steps s where s.holding_id=w.holding_id and s.n>w.n)
),
checks as (
  select 'duplicate_active' issue from active where external_reference is not null
    group by account_id,source,external_reference having count(*)>1
  union all
  select 'ambiguous_claim' from events e join chains c on e.id=c.id where e.external_reference is not null
    group by e.account_id,e.source,e.external_reference having count(distinct c.root_id)>1
  union all
  select 'invalid_reference' from events where external_reference is not null and
    (external_reference collate "C" !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$'
     or jsonb_typeof(body->'reference') is distinct from 'string'
     or body->>'reference' is distinct from external_reference)
  union all
  select 'multiple_active_replacements' from active a join chains c on c.id=a.id
    group by c.root_id having count(*)>1
  union all
  select 'broken_chain' from events e left join chains c on c.id=e.id
    left join events p on p.id=e.replaces_event_id left join events r on r.id=p.cancelled_by
    where c.id is null or (e.replaces_event_id is not null and
      (p.id is null or r.id is null or p.account_id<>e.account_id or p.source<>e.source
       or e.event_type='reversal' or p.event_type in ('reversal','transfer_in','transfer_out')
       or r.seq>=e.seq or r.request<>e.request or r.created_by_user_id<>e.created_by_user_id))
  union all
  select 'bad_reversal' from events r left join events p on p.id=r.reverses_event_id
    where r.event_type='reversal' and (p.id is null or p.event_type='reversal'
      or p.trade_date<>r.trade_date or p.seq>=r.seq or p.account_id<>r.account_id
      or r.external_reference is not null
      or exists(select 1 from public.investment_event_lines l where l.event_id=r.id)
      or exists(select 1 from public.investment_event_charges c where c.event_id=r.id))
  union all
  select 'cash_mismatch' from steps where cash_balance<0 or currency<>account_currency
    or cash_count<>case when body ? 'reinvestedUnits' then 0 when event_type in ('buy','sell','rights','dividend','deposit','withdrawal') then 1 else 0 end
    or fees<>coalesce((body->>'fee')::numeric,(select sum(value::numeric) from jsonb_each_text(body->'charges')),0)
    or cash is distinct from case event_type
      when 'deposit' then (body->>'amount')::numeric when 'withdrawal' then -(body->>'amount')::numeric
      when 'dividend' then case when not (body ? 'reinvestedUnits') then (body->>'amount')::numeric-coalesce((body->>'withholding')::numeric,0)-coalesce((body->>'deductions')::numeric,0) end when 'rights' then -gross-fees when 'buy' then -gross-fees when 'sell' then gross-fees end
  union all
  select 'holding_mismatch' from steps s where balance<0
    or security_count<>case when body ? 'reinvestedUnits' then 1 when event_type in ('deposit','withdrawal','dividend') then 0 else 1 end
    or (event_type='dividend' and body ? 'reinvestedUnits' and
        (units is distinct from (body->>'reinvestedUnits')::numeric or
         gross is distinct from (body->>'amount')::numeric-coalesce((body->>'withholding')::numeric,0)-coalesce((body->>'deductions')::numeric,0)))
    or (event_type='opening_position' and (n<>1 or (cost_status='unknown')<>(gross is null)))
    or (event_type in ('buy','rights','sell','opening_position') and
      (gross is distinct from (body->>'amount')::numeric
       or units is distinct from (body->>'quantity')::numeric*case when event_type='sell' then -1 else 1 end
       or not exists(select 1 from public.investment_holdings h where h.id=s.holding_id and
         h.account_id=s.account_id and h.instrument_id=(s.body->>'instrument')::uuid)))
  union all
  select 'transfer_mismatch' from facts f left join facts t on t.paired_out_id=f.id
    where f.event_type='transfer_out' and (t.id is null or t.event_type<>'transfer_in'
      or f.units<>-t.units or f.carried is distinct from t.carried or f.account_id=t.account_id
      or f.trade_date<>t.trade_date or f.currency<>t.currency)
  union all
  select 'lot_mismatch' from facts f where f.event_type in ('transfer_in','transfer_out') and
    ((f.event_type='transfer_in' and not exists(select 1 from active o where o.id=f.paired_out_id and o.event_type='transfer_out'))
     or f.units is distinct from (select sum(x.quantity_delta) from public.investment_event_lines x
         where x.event_id=f.id and x.line_kind='transfer_lot' and x.parent_lot_id is not null))
  union all
  select 'wac_mismatch' from wac w join steps s on s.holding_id=w.holding_id and s.n=w.n+1
    where w.cost<0 or (s.event_type='transfer_out' and
      round(s.carried,24) is distinct from round((w.cost*(-s.units))::numeric(100,50)/nullif(w.quantity,0),24))
  union all
  select 'basis_mismatch' from remaining where
    round(cost,24) is distinct from round((replay->>'basis')::numeric,24)
    or quantity is distinct from (select sum((x->>'units')::numeric) from jsonb_array_elements(replay->'lots') x)
    or exists(select 1 from jsonb_array_elements(replay->'lots') x
         where (x->>'basis')::numeric<0 or (x->>'units')::numeric<=0)
)
select (select count(*)::int from public.investment_accounts) accounts,
  (select count(*)::int from events) events, (select count(*)::int from active) active_events,
  (select count(*)::int from remaining) open_holdings,
  (select count(*)::int from checks) failures,
  coalesce((select jsonb_object_agg(issue,n) from (select issue,count(*) n from checks group by issue) g),'{}') issues;
