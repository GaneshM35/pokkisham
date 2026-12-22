-- Explicitly shared manual references. Account statements never flow into them.
create table public.market_prices (
  id uuid primary key default gen_random_uuid(), family_id uuid not null references public.families,
  instrument_id uuid not null references public.instruments, price_date date not null,
  price numeric(24,8) not null check(price>=0), price_text text generated always as (price::text) stored,
  currency text not null, source text not null default 'manual', unique(id,family_id),
  unique(family_id,instrument_id,price_date,source)
);
create table public.fx_rates (
  id uuid primary key default gen_random_uuid(), family_id uuid not null references public.families,
  base_currency text not null check(base_currency ~ '^[A-Z]{3}$'),
  quote_currency text not null check(quote_currency ~ '^[A-Z]{3}$' and quote_currency<>base_currency),
  rate_date date not null, rate numeric(24,8) not null check(rate>0),
  quote_per_base text generated always as (rate::text) stored,
  source text not null default 'manual', unique(id,family_id),
  unique(family_id,base_currency,quote_currency,rate_date,source)
);
create table public.account_valuations (
  id uuid primary key default gen_random_uuid(), family_id uuid not null, account_id uuid not null,
  holding_id uuid, valued_on date not null, currency text not null,
  total_value numeric(20,4) not null check(total_value>=0), unit_price numeric(24,8) check(unit_price>=0),
  total_text text generated always as (total_value::text) stored,
  price_text text generated always as (unit_price::text) stored,
  source text not null check(source in ('statement','manual_override')),
  quality text not null check(quality in ('statement','manual','estimated')),
  recorded_at timestamptz not null default clock_timestamp(),
  unique(id,family_id),
  foreign key(account_id,family_id) references public.investment_accounts(id,family_id),
  foreign key(holding_id,account_id,family_id) references public.investment_holdings(id,account_id,family_id)
);
create index account_valuation_history on public.account_valuations(account_id,holding_id,valued_on,recorded_at);
do $$
declare t text;
begin
  foreach t in array array['market_prices','fx_rates','account_valuations'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('create policy "Require a protected session" on public.%I as restrictive for all to authenticated using (private.has_protected_session()) with check (private.has_protected_session())',t);
    execute format('create trigger immutable_value before update or delete on public.%I for each row execute function private.immutable_investment()',t);
  end loop;
end;
$$;
create policy family_reference on public.market_prices for select to authenticated using(private.is_active_member(family_id));
create policy family_reference on public.fx_rates for select to authenticated using(private.is_active_member(family_id));
create policy visible_account on public.account_valuations for select to authenticated using(private.can_view_investment(account_id));
grant select(id,family_id,instrument_id,price_date,price_text,currency,source) on public.market_prices to authenticated;
grant select(id,family_id,base_currency,quote_currency,rate_date,quote_per_base,source) on public.fx_rates to authenticated;
grant select(id,family_id,account_id,holding_id,valued_on,currency,total_text,price_text,source,quality,recorded_at) on public.account_valuations to authenticated;

create function public.add_family_quote(p_family uuid,p_date date,p_value text,
  p_instrument uuid default null,p_base text default null,p_quote text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v numeric; result uuid;
begin
  perform private.require_protected_session();
  if private.has_permission(p_family,'create') is not true then perform private.deny(); end if;
  if not isfinite(p_date) or p_date>current_date then raise exception 'Invalid quote date'; end if;
  v:=private.investment_decimal(jsonb_build_object('value',p_value),'value',8);
  if p_instrument is not null and p_base is null and p_quote is null then
    insert into public.market_prices(family_id,instrument_id,price_date,price,currency)
      select p_family,id,p_date,v,trading_currency from public.instruments where id=p_instrument returning id into result;
    if not found then perform private.deny(); end if;
  elsif p_instrument is null then
    insert into public.fx_rates(family_id,base_currency,quote_currency,rate_date,rate)
      values(p_family,p_base,p_quote,p_date,v) returning id into result;
  else raise exception 'Choose an instrument or currency pair'; end if;
  perform private.write_audit(p_family,'quote.created','quote',result);
  return result;
end;
$$;
create function public.value_investment_account(p_account uuid,p_date date,p_total text,
 p_source text,p_holding uuid default null,p_price text default null,p_estimated boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare a public.investment_accounts; result uuid;
begin
  a:=private.lock_investment(p_account,true);
  if p_date<a.opened_on or p_date>current_date or (p_holding is not null and not exists(
    select 1 from public.investment_holdings where id=p_holding and account_id=a.id and opened_on<=p_date))
  then perform private.deny(); end if;
  insert into public.account_valuations(family_id,account_id,holding_id,valued_on,currency,total_value,unit_price,source,quality)
    values(a.family_id,a.id,p_holding,p_date,a.account_currency,
      private.investment_decimal(jsonb_build_object('total',p_total),'total',4),
      case when p_price is not null then private.investment_decimal(jsonb_build_object('price',p_price),'price',8) end,
      p_source,case when p_estimated then 'estimated' when p_source='statement' then 'statement' else 'manual' end)
    returning id into result;
  perform private.write_audit(a.family_id,'investment.valued','investment',a.id);
  return result;
end;
$$;
revoke execute on function public.add_family_quote,public.value_investment_account from public,anon;
grant execute on function public.add_family_quote,public.value_investment_account to authenticated;
