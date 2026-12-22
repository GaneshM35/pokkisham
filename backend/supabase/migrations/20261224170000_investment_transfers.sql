-- Transfer basis is derived, not a new settlement. Keep sub-paise fractions.
alter table public.investment_event_lines add column carried_basis numeric;
alter table public.investment_events add column paired_out_id uuid,
  add unique(paired_out_id),
  add foreign key(paired_out_id,family_id) references public.investment_events(id,family_id);

-- Reject history changes that would invalidate a previously exported lot.
-- Reverse dependent transfers newest first, then replay.
create function private.preserve_transfer_history() returns trigger
language plpgsql security definer set search_path='' as $$
declare cutoff bigint:=new.seq;
begin
  if new.reverses_event_id is not null then
    select seq into cutoff from public.investment_events where id=new.reverses_event_id;
  end if;
  if exists(select 1 from public.investment_events e where e.account_id=new.account_id
      and e.event_type='transfer_out' and (e.trade_date,e.seq)>(new.trade_date,cutoff)
      and not exists(select 1 from public.investment_events r where r.reverses_event_id=e.id))
  then raise exception 'Reverse dependent transfers first'; end if;
  return new;
end;
$$;
create trigger preserve_transfer_history before insert on public.investment_events
  for each row execute function private.preserve_transfer_history();

-- Verify basis on the server so a caller cannot supply a fabricated cost.
-- Replay only the source holding. The shared decimal engine independently
-- derives the two account snapshots from their own visible legs.
create function private.transfer_basis(p_holding uuid,p_units numeric) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  r record; source record; lot jsonb; lots jsonb:='[]'; kept jsonb; fragments jsonb:='[]';
  q numeric:=0; basis numeric:=0; cost numeric; need numeric; take numeric; available numeric;
begin
  for r in
    select e.event_type,e.cost_status,l.*,e.trade_date,e.seq,coalesce((select sum(c.amount) from public.investment_event_charges c
      where c.event_id=e.id and included_in_performance_cost),0) fee
    from public.investment_events e join public.investment_event_lines l on e.id=l.event_id
    where l.holding_id=p_holding and l.line_kind='security'
      and not exists(select 1 from public.investment_events v where v.reverses_event_id=e.id)
    union all
    select 'export',null,l.*,null,null,0 from (select (null::public.investment_event_lines).*) l
    order by trade_date nulls last, seq
  loop
    if r.event_type='export' then
      if q<p_units then raise exception 'Insufficient units'; end if;
      need:=p_units;
    elsif r.quantity_delta>0 then
      cost:=case when r.event_type='transfer_in' then r.carried_basis
                 when r.cost_status in ('unknown','partial') then null else r.amount+r.fee end;
      basis:=basis+cost;
      q:=q+r.quantity_delta;
      if r.event_type='transfer_in' then
        for source in select * from public.investment_event_lines where event_id=r.event_id
          and line_kind='transfer_lot' order by line_no loop
          lots:=lots||jsonb_build_object('id',source.id,'date',source.original_acquired_on,
            'units',source.quantity_delta,'basis',source.carried_basis);
        end loop;
      else
        lots:=lots||jsonb_build_object('id',r.id,'date',r.original_acquired_on,'units',r.quantity_delta,'basis',cost);
      end if;
      continue;
    else
      need:=-r.quantity_delta;
      basis:=case when q=need then 0 when r.event_type='transfer_out' then basis-r.carried_basis
        else basis-(basis*need)::numeric(100,50)/q end;
      q:=q-need;
    end if;
    kept:='[]';
    for lot in select value from jsonb_array_elements(lots) with ordinality
       order by value->>'date' nulls first,ordinality loop
      available:=(lot->>'units')::numeric;
      take:=least(available,need);
      if take>0 and r.event_type='export' then
        fragments:=fragments||jsonb_build_object('parent',lot->>'id','date',lot->>'date','units',take,
          'basis',((lot->>'basis')::numeric*take)::numeric(100,50)/available);
      end if;
      if available>take then
        kept:=kept||(lot||jsonb_build_object('units',available-take,
          'basis',((lot->>'basis')::numeric*(available-take))::numeric(100,50)/available));
      end if;
      need:=need-take;
    end loop;
    if need<>0 then raise exception 'Incomplete transfer lineage'; end if;
    lots:=kept;
  end loop;
  return jsonb_build_object('basis',(basis*p_units)::numeric(100,50)/q,'lots',fragments);
end;
$$;
create or replace function public.investment_ledger(p_account uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',e.id,'type',e.event_type,'date',e.trade_date,'currency',e.currency,
    'reverses',e.reverses_event_id,'replaces',e.replaces_event_id,'costStatus',e.cost_status,
    'lines',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'kind',l.line_kind,
       'holding',l.holding_id,'quantity',l.quantity_delta::text,'amount',coalesce(l.carried_basis,l.amount)::text,
       'price',l.unit_price::text,'acquired',l.original_acquired_on) order by l.line_no)
      from public.investment_event_lines l where l.event_id=e.id),'[]'),
    'charges',coalesce((select jsonb_agg(jsonb_build_object('kind',c.kind,'amount',c.amount::text))
      from public.investment_event_charges c where c.event_id=e.id),'[]')
  ) order by e.trade_date,e.seq),'[]')
  from public.investment_events e where e.account_id=p_account and private.can_view_investment(p_account);
$$;

create function public.transfer_investment(p_from uuid,p_to uuid,p_key text,p_instrument uuid,
  p_date date,p_quantity text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  a public.investment_accounts; b public.investment_accounts; prior public.investment_events;
  src uuid; dst uuid; outgoing uuid; incoming uuid; q numeric; calc jsonb; lot jsonb; n int:=1;
  payload jsonb:=jsonb_build_object('destination',p_to,'instrument',p_instrument,'date',p_date,'quantity',p_quantity);
begin
  if p_from=p_to or p_key like '@%' then raise exception 'Invalid transfer'; end if;
  if p_from<p_to then
    a:=private.lock_investment(p_from,true); b:=private.lock_investment(p_to,true);
  else
    b:=private.lock_investment(p_to,true); a:=private.lock_investment(p_from,true);
  end if;
  if a.family_id<>b.family_id or a.account_currency<>b.account_currency then perform private.deny(); end if;
  select * into prior from public.investment_events where account_id=a.id and idempotency_key=p_key;
  if found then
    if prior.request<>payload then raise exception 'Idempotency conflict'; end if;
    return prior.id;
  end if;
  q:=private.investment_decimal(payload,'quantity',8);
  if q<=0 or p_date is null or p_date>current_date or p_date<greatest(a.opened_on,b.opened_on)
    or exists(select 1 from public.investment_events e where e.account_id in (a.id,b.id) and e.trade_date>p_date
      and e.event_type<>'reversal' and not exists(select 1 from public.investment_events r where r.reverses_event_id=e.id))
    then raise exception 'Transfer must follow active history'; end if;
  select id into src from public.investment_holdings where account_id=a.id and instrument_id=p_instrument;
  if src is null then perform private.deny(); end if;
  calc:=private.transfer_basis(src,q);
  dst:=private.ensure_holding(b,p_instrument,p_date);
  insert into public.investment_events(account_id,family_id,event_type,trade_date,currency,idempotency_key,request,created_by_user_id)
    values(a.id,a.family_id,'transfer_out',p_date,a.account_currency,p_key,payload,auth.uid()) returning id into outgoing;
  insert into public.investment_events(account_id,family_id,event_type,trade_date,currency,idempotency_key,request,created_by_user_id,paired_out_id)
    values(b.id,b.family_id,'transfer_in',p_date,b.account_currency,'@'||gen_random_uuid()::text,'{}',auth.uid(),outgoing) returning id into incoming;
  insert into public.investment_event_lines(account_id,family_id,event_id,line_no,line_kind,holding_id,quantity_delta,carried_basis,currency)
    values(a.id,a.family_id,outgoing,1,'security',src,-q,(calc->>'basis')::numeric,a.account_currency),
          (b.id,b.family_id,incoming,1,'security',dst,q,(calc->>'basis')::numeric,b.account_currency);
  for lot in select value from jsonb_array_elements(calc->'lots') loop
    n:=n+1;
    insert into public.investment_event_lines(account_id,family_id,event_id,line_no,line_kind,holding_id,quantity_delta,carried_basis,currency,parent_lot_id,original_acquired_on)
      values(a.id,a.family_id,outgoing,n,'transfer_lot',src,-(lot->>'units')::numeric,(lot->>'basis')::numeric,a.account_currency,(lot->>'parent')::uuid,(lot->>'date')::date),
            (b.id,b.family_id,incoming,n,'transfer_lot',dst,(lot->>'units')::numeric,(lot->>'basis')::numeric,b.account_currency,(lot->>'parent')::uuid,(lot->>'date')::date);
  end loop;
  perform private.validate_investment_history(a.id);
  perform private.validate_investment_history(b.id);
  perform private.write_audit(a.family_id,'investment.transferred','investment',a.id);
  perform private.write_audit(b.family_id,'investment.received','investment',b.id);
  return outgoing;
end;
$$;

create function public.reverse_investment_transfer(p_from uuid,p_to uuid,p_out uuid,p_key text)
returns uuid language plpgsql security definer set search_path='' as $$
declare e public.investment_events; result uuid; prior public.investment_events;
begin
  if p_from=p_to or p_key like '@%' then raise exception 'Invalid transfer'; end if;
  perform private.lock_investment(least(p_from,p_to),true);
  perform private.lock_investment(greatest(p_from,p_to),true);
  select * into e from public.investment_events where paired_out_id=p_out and account_id=p_to;
  if not found or not exists(select 1 from public.investment_events where id=p_out and account_id=p_from)
    then perform private.deny(); end if;
  select * into prior from public.investment_events where account_id=p_from and idempotency_key=p_key;
  if found then
    if prior.reverses_event_id is distinct from p_out then raise exception 'Idempotency conflict'; end if;
    return prior.id;
  end if;
  insert into public.investment_events(account_id,family_id,event_type,trade_date,currency,idempotency_key,request,created_by_user_id,reverses_event_id)
    values(p_from,e.family_id,'reversal',e.trade_date,e.currency,p_key,'{}',auth.uid(),p_out) returning id into result;
  insert into public.investment_events(account_id,family_id,event_type,trade_date,currency,idempotency_key,request,created_by_user_id,reverses_event_id)
    values(p_to,e.family_id,'reversal',e.trade_date,e.currency,'@'||gen_random_uuid()::text,'{}',auth.uid(),e.id);
  perform private.validate_investment_history(p_from);
  perform private.validate_investment_history(p_to);
  perform private.write_audit(e.family_id,'investment.reversed','investment',p_from);
  perform private.write_audit(e.family_id,'investment.reversed','investment',p_to);
  return result;
end;
$$;
revoke execute on function private.preserve_transfer_history,private.transfer_basis,public.transfer_investment,
 public.reverse_investment_transfer from public,anon,authenticated;
grant execute on function public.transfer_investment,public.reverse_investment_transfer to authenticated;
