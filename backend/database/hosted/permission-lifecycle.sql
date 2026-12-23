-- Aggregate only. A legal owner or manager need not have a login.
with records(kind,id,family_id,manager,privacy,closed,inherited) as (
 select 'investment',id,family_id,managed_by_member_id,privacy,archived_at is not null,false from public.investment_accounts
 union all select 'document',id,family_id,managed_by_member_id,privacy,archived_at is not null,false from public.documents
 union all select 'reminder',id,family_id,managed_by_member_id,privacy,lifecycle='cancelled',source_document_id is not null from public.reminders
), grants as (
 select g.*,r.privacy,r.closed,r.inherited,r.family_id as parent_family
 from public.record_access_grants g left join records r on r.kind=g.record_type and r.id=g.record_id
 where g.revoked_at is null
), periods as (
 select 'account' kind,account_id id,effective_from,min(coalesce(effective_to,'infinity')) lo,
 max(coalesce(effective_to,'infinity')) hi,sum(share_percent) total from public.investment_account_owners group by account_id,effective_from
 union all select 'holding',holding_id,effective_from,min(coalesce(effective_to,'infinity')),
 max(coalesce(effective_to,'infinity')),sum(share_percent) from public.investment_holding_owners group by holding_id,effective_from
), checks as (
 select record_type||'.wrong_family_or_missing' issue from grants g where parent_family is distinct from family_id
 or not exists(select 1 from public.family_members m where m.id=g.grantee_member_id and m.family_id=g.family_id)
 union all select record_type||'.nonshared' from grants where privacy<>'shared'
 union all select record_type||'.closed' from grants where closed
 union all select record_type||'.inherited' from grants where inherited
 union all select record_type||'.inactive' from grants g where not exists(
 select 1 from public.family_memberships m where m.family_id=g.family_id and m.member_id=g.grantee_member_id and m.status='active')
 union all select record_type||'.prior_privacy_period' from grants g where exists(
 select 1 from public.audit_logs a where a.target_type=g.record_type and a.target_id=g.record_id
 and a.action in ('document.privacy_changed','reminder.privacy_changed')
 and a.metadata->>'from'='shared' and a.created_at>g.created_at)
 union all select kind||'.manager' from records r where not exists(
 select 1 from public.family_members m where m.id=r.manager and m.family_id=r.family_id)
 union all select kind||'.owner' from records r cross join lateral unnest(private.record_owner_ids(kind,r.id)) o(member)
 where not exists(select 1 from public.family_members m where m.id=o.member and m.family_id=r.family_id)
 union all select kind||'.period' from (select *,lead(effective_from,1,'infinity') over(partition by kind,id order by effective_from) nxt from periods) p
 where lo<>hi or hi<>nxt or total<>100
 union all select 'investment.missing_initial_owners' from public.investment_accounts a where not exists(
 select 1 from periods p where kind='account' and p.id=a.id and p.effective_from=a.opened_on)
 union all select 'holding.missing_initial_owners' from public.investment_holdings h where not exists(
 select 1 from periods p where kind='holding' and p.id=h.id and p.effective_from=h.opened_on)
)
select (select count(*)::int from records) records,(select count(*)::int from grants) active_grants,
 count(*)::int failures,coalesce((select jsonb_object_agg(issue,n) from
 (select issue,count(*) n from checks group by issue) x),'{}') issues from checks;
