-- Operator instruments retain global visibility. Manual additions never leave the family.
alter table public.instruments add column family_id uuid references public.families;
create policy local_catalogue on public.instruments as restrictive for select to authenticated
  using(family_id is null or private.is_active_member(family_id));

create table public.indian_listings (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families,
  instrument_id uuid not null references public.instruments,
  isin text not null check(isin ~ '^IN[A-Z0-9]{9}[0-9]$'),
  nse text, bse text, valid_from date not null, valid_to date,
  check(coalesce(nse,bse) is not null),
  check(nse ~ '^[A-Z0-9&.-]{1,24}$' and bse ~ '^[A-Z0-9&.-]{1,24}$'),
  check(valid_to>valid_from)
);
create unique index indian_isin on public.indian_listings(family_id,isin) where valid_to is null;
create unique index indian_nse on public.indian_listings(family_id,nse) where valid_to is null;
create unique index indian_bse on public.indian_listings(family_id,bse) where valid_to is null;
alter table public.indian_listings enable row level security;
revoke all on public.indian_listings from public,anon,authenticated;
grant select on public.indian_listings to authenticated;
create policy "Require a protected session" on public.indian_listings as restrictive for all to authenticated
 using(private.has_protected_session()) with check(private.has_protected_session());
create policy family_catalogue on public.indian_listings for select to authenticated using(private.is_active_member(family_id));

create function public.save_indian_listing(p_family uuid,p_name text,p_kind text,p_isin text,
 p_from date,p_nse text default null,p_bse text default null,p_instrument uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare i uuid:=p_instrument;
begin
 perform private.require_protected_session();
 perform private.lock_permission_members(p_family);
 if private.has_permission(p_family,case when i is null then 'create' else 'edit' end) is not true
    or p_kind not in ('equity','etf') or not isfinite(p_from) or p_from>current_date then perform private.deny(); end if;
 if i is null then
   insert into public.instruments(name,asset_class,instrument_kind,trading_currency,family_id)
     values(trim(p_name),'indian_equity',p_kind,'INR',p_family) returning id into i;
 else
   perform 1 from public.instruments where id=i and family_id=p_family and instrument_kind=p_kind for update;
   if not found then perform private.deny(); end if;
   update public.indian_listings set valid_to=p_from where instrument_id=i and valid_to is null and valid_from<p_from;
   if not found then raise exception 'Use a later effective date'; end if;
 end if;
 -- Retire old identities permanently in the manual namespace. Reuse needs explicit review.
 if exists(select 1 from public.indian_listings where family_id=p_family and instrument_id<>i
    and (isin=p_isin or nse=p_nse or bse=p_bse)) then raise exception 'Existing listing'; end if;
 insert into public.indian_listings(family_id,instrument_id,isin,nse,bse,valid_from)
   values(p_family,i,p_isin,p_nse,p_bse,p_from);
 perform private.write_audit(p_family,'instrument.listed','instrument',i);
 return i;
end;
$$;
revoke execute on function public.save_indian_listing from public,anon;
grant execute on function public.save_indian_listing to authenticated;

-- Definer RPCs bypass catalogue RLS. Guard their foreign keys too.
create function private.check_instrument_scope() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.instruments where id=new.instrument_id
      and (family_id is null or family_id=new.family_id)) then perform private.deny(); end if;
 return new;
end;
$$;
revoke execute on function private.check_instrument_scope from public,anon,authenticated,service_role;
create trigger holding_scope before insert on public.investment_holdings for each row execute function private.check_instrument_scope();
create trigger price_scope before insert on public.market_prices for each row execute function private.check_instrument_scope();
