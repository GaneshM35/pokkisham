-- Widen the type domain without touching existing rows.
alter table public.investment_events drop constraint investment_events_event_type_check,
 add constraint investment_events_event_type_check check(event_type in
 ('opening_position','buy','sell','deposit','withdrawal','reversal','transfer_in','transfer_out','dividend','split','bonus','rights'));
create or replace function private.preserve_transfer_history() returns trigger
language plpgsql security definer set search_path='' as $$
declare cutoff bigint:=new.seq;
begin
  if new.reverses_event_id is not null then
    select seq into cutoff from public.investment_events where id=new.reverses_event_id;
  end if;
  if exists(select 1 from public.investment_events e where e.account_id=new.account_id
      and e.event_type in ('transfer_out','split','bonus') and (e.trade_date,e.seq)>(new.trade_date,cutoff)
      and not exists(select 1 from public.investment_events r where r.reverses_event_id=e.id))
  then raise exception 'Reverse dependent transfers first or undo subsequent actions'; end if;
  return new;
end;
$$;


-- Verify basis on the server so a caller cannot supply a fabricated cost.
-- Replay only the source holding. The shared decimal engine independently
-- derives the two account snapshots from their own visible legs.
create or replace function private.transfer_basis(p_holding uuid,p_units numeric) returns jsonb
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
    elsif r.event_type='split' then
      select jsonb_agg(value||jsonb_build_object('units',((value->>'units')::numeric*(q+r.quantity_delta))/q) order by ordinality)
        into lots from jsonb_array_elements(lots) with ordinality;
      q:=q+r.quantity_delta;
      continue;
    elsif r.quantity_delta>0 then
      cost:=case when r.event_type='transfer_in' then r.carried_basis
                 when r.cost_status in ('unknown','partial') then null else r.amount+r.fee end;
      basis:=basis+cost;
      q:=q+r.quantity_delta;
      if r.event_type in ('transfer_in','bonus') then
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
    'source',e.source,'reference',e.external_reference,'settlement',e.settlement_date,
    'numerator',e.request->'event'->>'numerator','denominator',e.request->'event'->>'denominator',
    'lines',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'kind',l.line_kind,
       'holding',l.holding_id,'quantity',l.quantity_delta::text,'amount',coalesce(l.carried_basis,l.amount)::text,
       'price',l.unit_price::text,'acquired',l.original_acquired_on) order by l.line_no)
      from public.investment_event_lines l where l.event_id=e.id),'[]'),
    'charges',coalesce((select jsonb_agg(jsonb_build_object('kind',c.kind,'amount',c.amount::text))
      from public.investment_event_charges c where c.event_id=e.id),'[]')
  ) order by e.trade_date,e.seq),'[]')
  from public.investment_events e where e.account_id=p_account and private.can_view_investment(p_account);
$$;

create or replace function public.post_investment_event(p_account uuid,p_key text,p_event jsonb,p_correct uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  a public.investment_accounts; prev public.investment_events; old_event public.investment_events;
  payload jsonb:=jsonb_build_object('event',p_event,'correct',p_correct);
  k text:=p_event->>'type'; d date; h uuid; eid uuid; rid uuid; acquired date;
  amt numeric; qty numeric; fee numeric; price numeric; cash numeric; cost text; charge text; component numeric;
  units numeric; num numeric; den numeric; withholding numeric; deductions numeric; fragments jsonb; fragment jsonb; n int:=2;
begin
  a:=private.lock_investment(p_account);
  select * into prev from public.investment_events where account_id=a.id and idempotency_key=p_key;
  if found then
    if prev.request<>payload then raise exception 'Idempotency conflict'; end if;
    return prev.id;
  end if;
  if p_key like '@%' or jsonb_typeof(p_event) is distinct from 'object' or k is null
    or k not in ('opening_position','buy','sell','deposit','withdrawal','reversal','split','bonus','rights','dividend')
    or p_event - array['type','numerator','denominator','withholding','deductions','date','instrument','quantity','amount','fee','charges','delivery','price','acquired','evidence','notes','reference','settlement','costStatus'] <> '{}'
  then raise exception 'Invalid event'; end if;
  if (k not in ('split','bonus') and p_event ?| array['numerator','denominator'])
     or (k<>'dividend' and p_event ?| array['withholding','deductions'])
     or (k in ('split','bonus','rights','dividend') and
        (a.account_currency<>'INR' or p_event->>'reference' is null))
    then raise exception 'Invalid action or missing reference'; end if;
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
  if p_event ? 'delivery' and (k not in ('buy','sell','rights') or p_event->'delivery'<>'true'::jsonb)
  then raise exception 'Only delivery trades supported'; end if;
  if p_event ? 'charges' then
    if k not in ('buy','sell','rights') or p_event ? 'fee' or jsonb_typeof(p_event->'charges')<>'object'
       or (p_event->'charges') - array['brokerage','stt','gst','stamp','exchange','sebi','other'] <> '{}'
    then raise exception 'Invalid charges'; end if;
    for charge in select jsonb_object_keys(p_event->'charges') loop
      fee:=fee+private.investment_decimal(p_event->'charges',charge,4);
    end loop;
  end if;
  qty:=private.investment_decimal(p_event,'quantity',8);
  price:=private.investment_decimal(p_event,'price',8);
  if price<=0 then raise exception 'Invalid price'; end if;
  if p_event ? 'settlement' and (not isfinite((p_event->>'settlement')::date) or (p_event->>'settlement')::date<d)
    then raise exception 'Invalid settlement date'; end if;
  if k not in ('opening_position','split','bonus') and (coalesce(amt,0)<=0 or p_event ?| array['costStatus','acquired','evidence'])
    then raise exception 'Invalid settlement'; end if;
  if k in ('split','bonus','dividend') then
    select id into h from public.investment_holdings where account_id=a.id
      and instrument_id=(p_event->>'instrument')::uuid and opened_on<=d;
    if not found then raise exception 'Holding history required'; end if;
    if k='dividend' then
      withholding:=coalesce(private.investment_decimal(p_event,'withholding',4),0);
      deductions:=coalesce(private.investment_decimal(p_event,'deductions',4),0);
      cash:=amt-withholding-deductions;
      if cash<0 or p_event ?| array['price','quantity','fee'] then raise exception 'Invalid dividend'; end if;
    else
      if p_event - array['type','date','instrument','reference','notes','numerator','denominator'] <> '{}'
         or coalesce(p_event->>'numerator','') !~ '^[1-9][0-9]{0,7}$'
         or coalesce(p_event->>'denominator','') !~ '^[1-9][0-9]{0,7}$'
         or jsonb_typeof(p_event->'numerator')<>'string' or jsonb_typeof(p_event->'denominator')<>'string'
      then raise exception 'Invalid action ratio'; end if;
      num:=(p_event->>'numerator')::numeric;
      den:=(p_event->>'denominator')::numeric;
      if exists(select 1 from public.investment_events e join public.investment_event_lines l on l.event_id=e.id
        where l.holding_id=h and (e.trade_date>d or (e.trade_date=d and e.event_type=k))
        and not exists(select 1 from public.investment_events v where v.reverses_event_id=e.id))
      then raise exception 'Duplicate action or later history'; end if;
      select sum(l.quantity_delta) into units from public.investment_event_lines l
        join public.investment_events e on e.id=l.event_id where l.holding_id=h and l.line_kind='security'
        and not exists(select 1 from public.investment_events v where v.reverses_event_id=e.id);
      if coalesce(units,0)<=0 or (k='split' and num=den) then raise exception 'Invalid entitlement'; end if;
      fragments:=private.transfer_basis(h,units)->'lots';
      if exists(select 1 from jsonb_array_elements(fragments) x where mod((x->>'units')::numeric*num,den)<>0)
      then raise exception 'Fractional entitlement requires review'; end if;
      qty:=units*num/den;
      if k='split' then qty:=qty-units; else acquired:=d; amt:=0; end if;
    end if;
  elsif k in ('deposit','withdrawal') then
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
    elsif k in ('buy','rights') then acquired:=d; cash:=-amt-fee;
    else
      if fee>amt then raise exception 'Invalid fee'; end if;
      qty:=-qty; cash:=amt-fee;
    end if;
  end if;
  insert into public.investment_events(family_id,account_id,event_type,trade_date,currency,idempotency_key,
    request,created_by_user_id,replaces_event_id,original_acquired_on,cost_status,evidence_note,notes,external_reference,settlement_date)
    values(a.family_id,a.id,k,d,a.account_currency,p_key,payload,auth.uid(),p_correct,acquired,cost,
      p_event->>'evidence',p_event->>'notes',p_event->>'reference',(p_event->>'settlement')::date) returning id into eid;
  if k='dividend' then
    insert into public.investment_event_lines(family_id,account_id,event_id,line_no,line_kind,holding_id,amount,currency)
      values(a.family_id,a.id,eid,1,'income',h,amt,a.account_currency),
            (a.family_id,a.id,eid,3,'withholding',h,withholding,a.account_currency),
            (a.family_id,a.id,eid,4,'cost_adjust',h,deductions,a.account_currency);
  elsif h is not null then
    insert into public.investment_event_lines(family_id,account_id,event_id,line_no,line_kind,holding_id,quantity_delta,amount,unit_price,currency,original_acquired_on)
      values(a.family_id,a.id,eid,1,'security',h,qty,amt,price,a.account_currency,acquired);
  end if;
  if k='bonus' then
    for fragment in select value from jsonb_array_elements(fragments) loop
      n:=n+1;
      insert into public.investment_event_lines(family_id,account_id,event_id,line_no,line_kind,holding_id,
        quantity_delta,carried_basis,currency,parent_lot_id,original_acquired_on)
      values(a.family_id,a.id,eid,n,'transfer_lot',h,(fragment->>'units')::numeric*num/den,0,
        a.account_currency,(fragment->>'parent')::uuid,d);
    end loop;
  end if;
  if cash is not null then
    insert into public.investment_event_lines(family_id,account_id,event_id,line_no,line_kind,amount,currency)
      values(a.family_id,a.id,eid,2,'cash',cash,a.account_currency);
  end if;
  if p_event ? 'charges' then
    for charge in select jsonb_object_keys(p_event->'charges') loop
      component:=private.investment_decimal(p_event->'charges',charge,4);
      if component>0 then
        insert into public.investment_event_charges(family_id,account_id,event_id,amount,currency,kind,included_in_performance_cost)
          values(a.family_id,a.id,eid,component,a.account_currency,charge,true);
      end if;
    end loop;
  elsif fee>0 then
    insert into public.investment_event_charges(family_id,account_id,event_id,amount,currency,kind,included_in_performance_cost)
      values(a.family_id,a.id,eid,fee,a.account_currency,'trade_fee',true);
  end if;
  perform private.validate_investment_history(a.id);
  perform private.write_audit(a.family_id,'investment.posted','investment',a.id);
  return eid;
end;
$$;
