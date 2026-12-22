create table public.investment_account_holders (
  id uuid primary key default gen_random_uuid(), family_id uuid not null, account_id uuid not null,
  name text not null check(length(trim(name)) between 1 and 120), member_id uuid, ended_at timestamptz,
  unique(id,family_id),
  foreign key(account_id,family_id) references public.investment_accounts(id,family_id),
  foreign key(member_id,family_id) references public.family_members(id,family_id)
);
create table public.investment_holdings (
  id uuid primary key default gen_random_uuid(), family_id uuid not null, account_id uuid not null,
  instrument_id uuid not null references public.instruments,
  opened_on date not null, unique(account_id,instrument_id), unique(id,family_id),
  unique(id,account_id,family_id),
  foreign key(account_id,family_id) references public.investment_accounts(id,family_id)
);
create table public.investment_holding_owners (
  id uuid primary key default gen_random_uuid(), family_id uuid not null, account_id uuid not null,
  holding_id uuid not null, member_id uuid not null,
  share_percent numeric(7,4) not null check(share_percent > 0 and share_percent <= 100),
  share_text text generated always as (share_percent::text) stored,
  effective_from date not null, effective_to date check(effective_to > effective_from),
  foreign key(holding_id,account_id,family_id) references public.investment_holdings(id,account_id,family_id),
  foreign key(member_id,family_id) references public.family_members(id,family_id),
  unique(holding_id,member_id,effective_from), unique(id,family_id)
);

do $$
declare t text;
begin
  foreach t in array array['investment_account_holders','investment_holdings','investment_holding_owners'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('create policy "Require a protected session" on public.%I as restrictive for all to authenticated using (private.has_protected_session()) with check (private.has_protected_session())',t);
    execute format('create policy visible_account on public.%I for select to authenticated using (private.can_view_investment(account_id))',t);
  end loop;
end;
$$;
grant select on public.investment_account_holders, public.investment_holdings to authenticated;
grant select(id,family_id,account_id,holding_id,member_id,share_text,effective_from,effective_to)
  on public.investment_holding_owners to authenticated;

-- One serialized writer per account. Steward checks use legal owners only.
create function private.lock_investment(p_id uuid,p_steward boolean default false)
returns public.investment_accounts language plpgsql security definer set search_path='' as $$
declare a public.investment_accounts;
begin
  perform private.require_protected_session();
  select * into a from public.investment_accounts where id=p_id for update;
  if not found or a.archived_at is not null
    or private.can_edit_record(a.family_id,'investment',a.id,a.privacy,a.managed_by_member_id,
       private.record_owner_ids('investment',a.id)) is not true
    or (p_steward and not private.is_record_steward('investment',a.id))
  then perform private.deny(); end if;
  return a;
end;
$$;

-- One complete set per boundary. Unique member/start plus identical end dates
-- within a set and contiguous sets rule out overlap, gaps and partial totals.
create function private.check_investment_periods() returns trigger
language plpgsql security definer set search_path='' as $$
declare h uuid; first_day date; invalid boolean;
begin
  if tg_table_name in ('investment_holdings','investment_holding_owners') then
    if tg_table_name='investment_holdings' then h:=new.id; else h:=new.holding_id; end if;
    select opened_on into first_day from public.investment_holdings where id=h;
    with periods as (
      select effective_from, min(coalesce(effective_to,'infinity')) lo,
        max(coalesce(effective_to,'infinity')) hi, sum(share_percent) total,
        lead(effective_from,1,'infinity') over(order by effective_from) nxt
      from public.investment_holding_owners where holding_id=h group by effective_from
    ) select min(effective_from) is distinct from first_day or bool_or(total<>100 or lo<>hi or hi<>nxt)
      into invalid from periods;
  else
    if tg_table_name='investment_accounts' then h:=new.id; else h:=new.account_id; end if;
    select opened_on into first_day from public.investment_accounts where id=h;
    with periods as (
      select effective_from, min(coalesce(effective_to,'infinity')) lo,
        max(coalesce(effective_to,'infinity')) hi, sum(share_percent) total,
        lead(effective_from,1,'infinity') over(order by effective_from) nxt
      from public.investment_account_owners where account_id=h group by effective_from
    ) select min(effective_from) is distinct from first_day or bool_or(total<>100 or lo<>hi or hi<>nxt)
      into invalid from periods;
  end if;
  if invalid then raise exception 'Ownership periods must be continuous and total 100'; end if;
  return null;
end;
$$;
create function private.end_investment_period() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' or old.effective_to is not null or new.effective_to is null
     or (to_jsonb(old)-'effective_to'-'share_text') <> (to_jsonb(new)-'effective_to'-'share_text')
  then raise exception 'Ownership history is immutable'; end if;
  return new;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['investment_accounts','investment_holdings','investment_account_owners','investment_holding_owners'] loop
    execute format('create constraint trigger investment_periods after insert or update on public.%I deferrable initially deferred for each row execute function private.check_investment_periods()',t);
    if t like '%owners' then
      execute format('create trigger immutable_ownership before update or delete on public.%I for each row execute function private.end_investment_period()',t);
    end if;
  end loop;
end;
$$;

create function public.set_investment_owners(p_account uuid,p_shares jsonb,p_holding uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare a public.investment_accounts; item jsonb; total numeric:=0;
begin
  a:=private.lock_investment(p_account,true);
  if p_holding is null then
    update public.investment_account_owners set effective_to=current_date where account_id=a.id and effective_to is null;
  else
    update public.investment_holding_owners set effective_to=current_date
      where account_id=a.id and holding_id=p_holding and effective_to is null;
  end if;
  if not found then perform private.deny(); end if;
  for item in select * from jsonb_array_elements(p_shares) loop
    if jsonb_typeof(item->'share') is distinct from 'string' or item->>'share' !~ '^[0-9]{1,3}([.][0-9]{1,4})?$'
    then raise exception 'Invalid share'; end if;
    total:=total+(item->>'share')::numeric;
    if p_holding is null then
      insert into public.investment_account_owners(family_id,account_id,member_id,share_percent,effective_from)
        values(a.family_id,a.id,(item->>'member')::uuid,(item->>'share')::numeric,current_date);
    else
      insert into public.investment_holding_owners(family_id,account_id,holding_id,member_id,share_percent,effective_from)
        values(a.family_id,a.id,p_holding,(item->>'member')::uuid,(item->>'share')::numeric,current_date);
    end if;
  end loop;
  if total<>100 then raise exception 'Shares must total 100'; end if;
  perform private.write_audit(a.family_id,case when p_holding is null then 'investment.owners' else 'investment.beneficiaries' end,'investment',a.id);
end;
$$;
create function public.set_investment_holders(p_account uuid,p_holders jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare a public.investment_accounts; item jsonb;
begin
  a:=private.lock_investment(p_account,true);
  if jsonb_typeof(p_holders) is distinct from 'array' then raise exception 'Expected holders'; end if;
  update public.investment_account_holders set ended_at=now() where account_id=a.id and ended_at is null;
  for item in select * from jsonb_array_elements(p_holders) loop
    insert into public.investment_account_holders(family_id,account_id,name,member_id)
      values(a.family_id,a.id,item->>'name',(item->>'member')::uuid);
  end loop;
  perform private.write_audit(a.family_id,'investment.holders','investment',a.id);
end;
$$;
revoke execute on function private.lock_investment,private.check_investment_periods,private.end_investment_period,
 public.set_investment_owners,public.set_investment_holders from public,anon,authenticated;
grant execute on function public.set_investment_owners,public.set_investment_holders to authenticated;
