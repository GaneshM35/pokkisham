create or replace function public.post_investment_event(p_account uuid,p_key text,p_event jsonb,p_correct uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  a public.investment_accounts; prev public.investment_events; old_event public.investment_events;
  payload jsonb:=jsonb_build_object('event',p_event,'correct',p_correct);
  k text:=p_event->>'type'; d date; h uuid; eid uuid; rid uuid; acquired date;
  amt numeric; qty numeric; fee numeric; price numeric; cash numeric; cost text; charge text; component numeric;
begin
  a:=private.lock_investment(p_account);
  select * into prev from public.investment_events where account_id=a.id and idempotency_key=p_key;
  if found then
    if prev.request<>payload then raise exception 'Idempotency conflict'; end if;
    return prev.id;
  end if;
  if p_key like '@%' or jsonb_typeof(p_event) is distinct from 'object' or k is null
    or k not in ('opening_position','buy','sell','deposit','withdrawal','reversal')
    or p_event - array['type','date','instrument','quantity','amount','fee','charges','delivery','price','acquired','evidence','notes','reference','settlement','costStatus'] <> '{}'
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
  if p_event ? 'delivery' and (k not in ('buy','sell') or p_event->'delivery'<>'true'::jsonb)
  then raise exception 'Only delivery trades supported'; end if;
  if p_event ? 'charges' then
    if k not in ('buy','sell') or p_event ? 'fee' or jsonb_typeof(p_event->'charges')<>'object'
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
