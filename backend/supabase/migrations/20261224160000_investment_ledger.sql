-- Header and line identity are account-local. Reversals are independent
-- tombstones, preserving the immutable original and all its lines.
create table public.investment_events (
  id uuid primary key default gen_random_uuid(), family_id uuid not null, account_id uuid not null,
  seq bigint generated always as identity,
  event_type text not null check(event_type in ('opening_position','deposit','withdrawal','buy','sell','reversal','transfer_in','transfer_out')),
  trade_date date not null, settlement_date date, currency text not null,
  source text not null default 'manual', external_reference text,
  idempotency_key text not null check(length(trim(idempotency_key)) between 1 and 120),
  request jsonb not null,
  original_acquired_on date check(original_acquired_on<=trade_date),
  cost_status text check(cost_status in ('known','partial','unknown')),
  evidence_note text, notes text,
  created_at timestamptz not null default now(), created_by_user_id uuid not null,
  reverses_event_id uuid unique, replaces_event_id uuid unique,
  check ((event_type='reversal')=(reverses_event_id is not null)),
  unique(id,family_id), unique(id,account_id,family_id), unique(account_id,idempotency_key),
  foreign key(account_id,family_id) references public.investment_accounts(id,family_id),
  foreign key(reverses_event_id,account_id,family_id) references public.investment_events(id,account_id,family_id),
  foreign key(replaces_event_id,account_id,family_id) references public.investment_events(id,account_id,family_id)
);
create index investment_order on public.investment_events(account_id,trade_date,seq);
create unique index investment_reference on public.investment_events(account_id,source,external_reference)
  where external_reference is not null and replaces_event_id is null;

create table public.investment_event_lines (
  id uuid primary key default gen_random_uuid(), family_id uuid not null, account_id uuid not null,
  event_id uuid not null, line_no integer not null, line_kind text not null check(line_kind in ('cash','security','transfer_lot','income','withholding','cost_adjust','cash_in_lieu')),
  holding_id uuid, quantity_delta numeric(24,8), amount numeric(20,4), unit_price numeric(24,8),
  currency text not null, original_acquired_on date, parent_lot_id uuid,
  check (line_kind not in ('security','transfer_lot') or holding_id is not null),
  check (line_kind<>'cash' or holding_id is null),
  check (case when line_kind in ('security','transfer_lot') then quantity_delta is not null else amount is not null end),
  unique(id,family_id), unique(event_id,line_no),
  foreign key(event_id,account_id,family_id) references public.investment_events(id,account_id,family_id),
  foreign key(holding_id,account_id,family_id) references public.investment_holdings(id,account_id,family_id),
  foreign key(parent_lot_id,family_id) references public.investment_event_lines(id,family_id)
);
create index investment_lines on public.investment_event_lines(account_id,holding_id);
create table public.investment_event_charges (
  id uuid primary key default gen_random_uuid(), family_id uuid not null, account_id uuid not null,
  event_id uuid not null, amount numeric(20,4) not null check(amount>0), currency text not null,
  kind text not null, included_in_performance_cost boolean not null, unique(id,family_id),
  foreign key(event_id,account_id,family_id) references public.investment_events(id,account_id,family_id)
);

create function private.immutable_investment() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Posted investment history is immutable'; end;
$$;
do $$
declare t text;
begin
  foreach t in array array['investment_events','investment_event_lines','investment_event_charges'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('create policy "Require a protected session" on public.%I as restrictive for all to authenticated using (private.has_protected_session()) with check (private.has_protected_session())',t);
    execute format('create policy visible_account on public.%I for select to authenticated using (private.can_view_investment(account_id))',t);
    execute format('create trigger immutable_post before update or delete on public.%I for each row execute function private.immutable_investment()',t);
  end loop;
end;
$$;
-- Do not expose sequence gaps, retry payloads, transfer links or raw numerics.
grant select(id,family_id,account_id,event_type,trade_date,settlement_date,currency,source,
  external_reference,original_acquired_on,cost_status,evidence_note,notes,created_at,reverses_event_id,replaces_event_id)
  on public.investment_events to authenticated;
grant select(id,family_id,account_id,event_id,line_no,line_kind,holding_id,currency,original_acquired_on)
  on public.investment_event_lines to authenticated;
grant select(id,family_id,account_id,event_id,kind,currency,included_in_performance_cost)
  on public.investment_event_charges to authenticated;

create function public.investment_ledger(p_account uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',e.id,'type',e.event_type,'date',e.trade_date,'currency',e.currency,
    'reverses',e.reverses_event_id,'replaces',e.replaces_event_id,'costStatus',e.cost_status,
    'lines',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'kind',l.line_kind,
       'holding',l.holding_id,'quantity',l.quantity_delta::text,'amount',l.amount::text,
       'price',l.unit_price::text,'acquired',l.original_acquired_on) order by l.line_no)
      from public.investment_event_lines l where l.event_id=e.id),'[]'),
    'charges',coalesce((select jsonb_agg(jsonb_build_object('kind',c.kind,'amount',c.amount::text))
      from public.investment_event_charges c where c.event_id=e.id),'[]')
  ) order by e.trade_date,e.seq),'[]')
  from public.investment_events e where e.account_id=p_account and private.can_view_investment(p_account);
$$;

create function private.investment_decimal(p_body jsonb,p_key text,p_places int) returns numeric
language plpgsql immutable set search_path='' as $$
begin
  if not (p_body ? p_key) then return null; end if;
  if jsonb_typeof(p_body->p_key) <> 'string' or (p_body->>p_key) !~ ('^[0-9]{1,16}([.][0-9]{1,'||p_places||'})?$')
  then raise exception 'Invalid decimal %',p_key; end if;
  return (p_body->>p_key)::numeric;
end;
$$;

create function private.validate_investment_history(p_account uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if exists(
    select 1 from (
      select sum(case when l.line_kind='cash' then l.amount else l.quantity_delta end)
        over(partition by l.holding_id order by e.trade_date,e.seq) balance,
        e.event_type, row_number() over(partition by l.holding_id order by e.trade_date,e.seq) n
      from public.investment_events e join public.investment_event_lines l on l.event_id=e.id
      where e.account_id=p_account and l.line_kind in ('security','cash')
        and not exists(select 1 from public.investment_events r where r.reverses_event_id=e.id)
    ) b where b.balance<0 or (b.event_type='opening_position' and n<>1)
  ) then raise exception 'Invalid opening or negative balance'; end if;
end;
$$;

create function private.ensure_holding(a public.investment_accounts,i uuid,d date) returns uuid
language plpgsql security definer set search_path='' as $$
declare h uuid;
begin
  if not exists(select 1 from public.instruments where id=i and trading_currency=a.account_currency)
    then raise exception 'Invalid instrument or currency'; end if;
  select id into h from public.investment_holdings where account_id=a.id and instrument_id=i;
  if h is null then
    insert into public.investment_holdings(family_id,account_id,instrument_id,opened_on)
      values(a.family_id,a.id,i,d) returning id into h;
    insert into public.investment_holding_owners(family_id,account_id,holding_id,member_id,share_percent,effective_from)
      select family_id,account_id,h,member_id,share_percent,d from public.investment_account_owners
      where account_id=a.id and effective_from<=d and (effective_to is null or effective_to>d);
  elsif exists(select 1 from public.investment_holdings where id=h and opened_on>d) then
    raise exception 'Date precedes holding ownership';
  end if;
  return h;
end;
$$;

create function public.post_investment_event(p_account uuid,p_key text,p_event jsonb,p_correct uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  a public.investment_accounts; prev public.investment_events; old_event public.investment_events;
  payload jsonb:=jsonb_build_object('event',p_event,'correct',p_correct);
  k text:=p_event->>'type'; d date; h uuid; eid uuid; rid uuid; acquired date;
  amt numeric; qty numeric; fee numeric; price numeric; cash numeric; cost text;
begin
  a:=private.lock_investment(p_account);
  select * into prev from public.investment_events where account_id=a.id and idempotency_key=p_key;
  if found then
    if prev.request<>payload then raise exception 'Idempotency conflict'; end if;
    return prev.id;
  end if;
  if p_key like '@%' or jsonb_typeof(p_event) is distinct from 'object' or k is null
    or k not in ('opening_position','buy','sell','deposit','withdrawal','reversal')
    or p_event - array['type','date','instrument','quantity','amount','fee','price','acquired','evidence','notes','reference','settlement','costStatus'] <> '{}'
  then raise exception 'Invalid event'; end if;
  if p_correct is not null then
    select * into old_event from public.investment_events where id=p_correct and account_id=a.id;
    if not found or old_event.event_type in ('reversal','transfer_in','transfer_out')
      or exists(select 1 from public.investment_events where reverses_event_id=p_correct)
    then perform private.deny(); end if;
    insert into public.investment_events(family_id,account_id,event_type,trade_date,currency,
      idempotency_key,request,created_by_user_id,reverses_event_id)
      values(a.family_id,a.id,'reversal',old_event.trade_date,a.account_currency,
      case when k='reversal' then p_key else '@'||gen_random_uuid()::text end,payload,auth.uid(),p_correct)
      returning id into rid;
    perform private.write_audit(a.family_id,'investment.reversed','investment',a.id);
  end if;
  if k='reversal' then
    if rid is null or p_event - 'type' <> '{}' then raise exception 'Invalid reversal'; end if;
    perform private.validate_investment_history(a.id);
    return rid;
  end if;
  d:=(p_event->>'date')::date;
  if d is null or d<a.opened_on or d>current_date or d::text<>p_event->>'date' then raise exception 'Invalid trade date'; end if;
  amt:=private.investment_decimal(p_event,'amount',4);
  fee:=coalesce(private.investment_decimal(p_event,'fee',4),0);
  qty:=private.investment_decimal(p_event,'quantity',8);
  price:=private.investment_decimal(p_event,'price',8);
  if p_event ? 'settlement' and (not isfinite((p_event->>'settlement')::date) or (p_event->>'settlement')::date<d)
    then raise exception 'Invalid settlement date'; end if;
  if k<>'opening_position' and (coalesce(amt,0)<=0 or p_event ?| array['costStatus','acquired','evidence'])
    then raise exception 'Invalid settlement'; end if;
  if k in ('deposit','withdrawal') then
    if p_event ?| array['instrument','price','quantity','fee'] then raise exception 'Invalid cash movement'; end if;
    cash:=case when k='deposit' then amt else -amt end;
  else
    if coalesce(qty,0)<=0 then raise exception 'Invalid quantity'; end if;
    h:=private.ensure_holding(a,(p_event->>'instrument')::uuid,d);
    if k='opening_position' then
      cost:=coalesce(p_event->>'costStatus',case when amt is null then 'unknown' else 'known' end);
      if (cost='unknown')<>(amt is null) or fee<>0 then raise exception 'Invalid opening cost'; end if;
      acquired:=(p_event->>'acquired')::date;
      if not isfinite(acquired) then raise exception 'Invalid acquisition date'; end if;
    elsif k='buy' then acquired:=d; cash:=-amt-fee;
    else
      if fee>amt then raise exception 'Invalid fee'; end if;
      qty:=-qty; cash:=amt-fee;
    end if;
  end if;
  insert into public.investment_events(family_id,account_id,event_type,trade_date,currency,idempotency_key,
    request,created_by_user_id,replaces_event_id,original_acquired_on,cost_status,evidence_note,notes,external_reference,settlement_date)
    values(a.family_id,a.id,k,d,a.account_currency,p_key,payload,auth.uid(),p_correct,acquired,cost,
      p_event->>'evidence',p_event->>'notes',p_event->>'reference',(p_event->>'settlement')::date) returning id into eid;
  if h is not null then
    insert into public.investment_event_lines(family_id,account_id,event_id,line_no,line_kind,holding_id,quantity_delta,amount,unit_price,currency,original_acquired_on)
      values(a.family_id,a.id,eid,1,'security',h,qty,amt,price,a.account_currency,acquired);
  end if;
  if cash is not null then
    insert into public.investment_event_lines(family_id,account_id,event_id,line_no,line_kind,amount,currency)
      values(a.family_id,a.id,eid,2,'cash',cash,a.account_currency);
  end if;
  if fee>0 then
    insert into public.investment_event_charges(family_id,account_id,event_id,amount,currency,kind,included_in_performance_cost)
      values(a.family_id,a.id,eid,fee,a.account_currency,'trade_fee',true);
  end if;
  perform private.validate_investment_history(a.id);
  perform private.write_audit(a.family_id,'investment.posted','investment',a.id);
  return eid;
end;
$$;
revoke execute on function private.immutable_investment,private.investment_decimal,private.validate_investment_history,
  private.ensure_holding,public.post_investment_event,public.investment_ledger from public,anon,authenticated;
grant execute on function public.post_investment_event,public.investment_ledger to authenticated;
