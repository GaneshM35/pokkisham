-- Stable read boundary. A cursor is an authorized account event UUID, never global sequence data.
create index investment_charge_event on public.investment_event_charges(event_id);
create index investment_latest_event on public.investment_events(account_id,seq desc) include(id);
create function public.investment_page(p_account uuid,p_after uuid default null,
  p_revision uuid default null,p_limit integer default 200) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  revision uuid;
  cursor_date date := '-infinity';
  cursor_seq bigint := 0;
  answer jsonb;
begin
  if private.has_protected_session() is not true or private.can_view_investment(p_account) is not true then
    raise insufficient_privilege;
  end if;
  if p_limit is null or p_limit not between 1 and 250 then raise exception 'Invalid page size'; end if;
  -- Event rows are append-only. Existing RPCs lock this account before assigning seq.
  select id into revision from public.investment_events where account_id=p_account order by seq desc limit 1;
  if p_after is not null then
    if p_revision is null or p_revision is distinct from revision then raise exception 'Ledger changed'; end if;
    select trade_date,seq into cursor_date,cursor_seq from public.investment_events
      where account_id=p_account and id=p_after;
    if not found then raise exception 'Invalid cursor'; end if;
  elsif p_revision is not null then raise exception 'Invalid cursor';
  end if;
  with window_rows as materialized (
    select * from public.investment_events
    where account_id=p_account and (trade_date,seq)>(cursor_date,cursor_seq)
    order by trade_date,seq limit p_limit+1
  ), page as (select * from window_rows order by trade_date,seq limit p_limit)
  select jsonb_build_object('revision',revision,
    'next',case when (select count(*) from window_rows)>p_limit then
      (select id from page order by trade_date desc,seq desc limit 1) end,
    'events',coalesce(jsonb_agg(jsonb_build_object(
    'id',e.id,'type',e.event_type,'date',e.trade_date,'currency',e.currency,
    'reverses',e.reverses_event_id,'replaces',e.replaces_event_id,'costStatus',e.cost_status,
    'source',e.source,'reference',e.external_reference,'settlement',e.settlement_date,
    'numerator',e.request->'event'->>'numerator','denominator',e.request->'event'->>'denominator',
    'lines',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'kind',l.line_kind,
       'holding',l.holding_id,'quantity',l.quantity_delta::text,'amount',coalesce(l.carried_basis,l.amount)::text,
       'price',l.unit_price::text,'acquired',l.original_acquired_on) order by l.line_no)
      from public.investment_event_lines l where l.event_id=e.id),'[]'),
    'charges',coalesce((select jsonb_agg(jsonb_build_object('kind',c.kind,'amount',c.amount::text) order by c.kind,c.id)
      from public.investment_event_charges c where c.event_id=e.id),'[]')
  ) order by e.trade_date,e.seq),'[]'))
  into answer from page e;
  if octet_length(answer::text)>2097152 then raise exception 'Page exceeds read limit'; end if;
  return answer;
end;
$$;

-- All catalogue, price, ownership and permission reads and the first ledger window
-- share the caller's single statement snapshot and normal RLS policies.
create function public.equity_snapshot(p_family uuid,p_account uuid default null) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare
  accounts jsonb;
  selected uuid;
  result jsonb;
begin
  select coalesce(jsonb_agg(a),'[]') into accounts from (
    select id,name,privacy,opened_on,managed_by_member_id from public.investment_accounts
    where family_id=p_family and account_currency='INR' and account_kind='demat' and archived_at is null
    order by name,id
  ) a;
  select (a->>'id')::uuid into selected from jsonb_array_elements(accounts) with ordinality as t(a,n)
    where p_account is null or (a->>'id')::uuid=p_account order by n limit 1;
  select jsonb_build_object(
    'accounts',accounts,
    'ledger',case when selected is not null then public.investment_page(selected) end,
    'people',(select coalesce(jsonb_agg(r),'[]') from (
      select id,display_name from public.family_members
      where family_id=p_family order by id) r),
    'listings',(select coalesce(jsonb_agg(r),'[]') from (
      select id,family_id,instrument_id,isin,nse,bse,valid_from,valid_to from public.indian_listings
      where family_id=p_family order by valid_from desc,id) r),
    'names',(select coalesce(jsonb_agg(r),'[]') from (
      select id,name,instrument_kind from public.instruments
      where family_id=p_family order by id) r),
    'positions',(select coalesce(jsonb_agg(r),'[]') from (
      select id,instrument_id from public.investment_holdings
      where account_id=selected order by id) r),
    'quotes',(select coalesce(jsonb_agg(r),'[]') from (
      select instrument_id,price_date,price_text from public.market_prices
      where family_id=p_family and currency='INR' and selected is not null order by price_date desc,id) r),
    'valuations',(select coalesce(jsonb_agg(r),'[]') from (
      select holding_id,valued_on,price_text,source,recorded_at from public.account_valuations
      where account_id=selected order by valued_on desc,recorded_at desc,id) r),
    'owners',(select coalesce(jsonb_agg(r),'[]') from (
      select member_id,share_text from public.investment_account_owners
      where account_id=selected and effective_to is null order by member_id) r),
    'benefits',(select coalesce(jsonb_agg(r),'[]') from (
      select holding_id,member_id,share_text from public.investment_holding_owners
      where account_id=selected and effective_to is null order by holding_id,member_id) r),
    'grants',(select coalesce(jsonb_agg(r),'[]') from (
      select id,grantee_member_id,access_level from public.record_access_grants
      where record_type='investment' and record_id=selected and revoked_at is null order by id) r)
  ) into result;
  if octet_length(result::text)>4194304 then raise exception 'Snapshot exceeds read limit'; end if;
  return result;
end;
$$;
revoke execute on function public.investment_page,public.equity_snapshot from public,anon;
grant execute on function public.investment_page,public.equity_snapshot to authenticated;
