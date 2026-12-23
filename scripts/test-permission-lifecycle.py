"""Integration test for a disposable, network-isolated local PostgreSQL fixture only."""
import subprocess
import sys
import time
import uuid


if not __debug__ or sys.argv[1:] not in ([], ['--baseline']):
    sys.exit('Run without optimization, optionally with --baseline')
network = subprocess.check_output(
    ['docker', 'inspect', '-f', '{{.HostConfig.NetworkMode}}', 'pok-610-local'], text=True)
if network.strip() != 'none':
    sys.exit('A disposable isolated fixture is required')


class Session:
    def __init__(self):
        self.p = subprocess.Popen(
            ['docker', 'exec', '-i', 'pok-610-local', 'sh', '-c', 'exec psql -XqAt -h /tmp postgres 2>&1'],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        self.pid = self.run("set statement_timeout='12s'; select pg_backend_pid()")

    def start(self, sql):
        self.p.stdin.write(sql + ";\n\\echo END :SQLSTATE\n")
        self.p.stdin.flush()

    def finish(self, expected='00000'):
        rows = []
        for line in self.p.stdout:
            if line.startswith('END '):
                self.code = line.strip().split()[1]
                assert self.code in expected.split(), (self.code, expected)
                return '\n'.join(rows)
            rows.append(line.strip())
        raise RuntimeError('psql stopped')

    def run(self, sql, expected='00000'):
        self.start(sql)
        return self.finish(expected)

    def login(self, user, aal='aal2'):
        self.run(f"""set role authenticated;
          set request.jwt.claims='{{"sub":"{user}","role":"authenticated","aal":"{aal}"}}'""")


root, a, b, reader = [Session() for _ in range(4)]


def user():
    uid = str(uuid.uuid4())
    root.run(f"""insert into auth.users(id,email,email_confirmed_at)
        values('{uid}','{uid}@example.test',now());
        insert into auth.mfa_factors(user_id,factor_type,status) values('{uid}','totp','verified')""")
    return uid


owner, target = user(), user()
a.login(owner)
b.login(owner)
reader.login(target)
family = a.run("select public.create_family('Synthetic','Manager')")
manager = root.run(f"select member_id from public.family_memberships where family_id='{family}'")
role = root.run("select id from public.roles where kind='member'")


def join(uid, session):
    token = a.run(f"""select invite_token from public.create_invitation(
        '{family}','{uid}@example.test','{role}',null,'Synthetic')""")
    session.run(f"select public.accept_invitation('{token}')")
    return root.run(f"""select member_id from public.family_memberships
        where family_id='{family}' and user_id='{uid}' and status='active'""")


member = join(target, reader)


def account():
    return a.run(f"""select public.create_investment_account(
        '{family}','Synthetic','demat','INR','2020-01-01','{manager}')""")


def share(record, kind='investment', person=member):
    return f"select public.grant_record_access('{kind}','{record}','{person}','edit')"


def privacy(record, value, kind='investment'):
    if kind == 'investment':
        return f"select public.manage_investment_account('{record}',p_privacy=>'{value}')"
    return f"select public.set_{kind}_privacy('{record}','{value}')"


def state(record, kind='investment'):
    table = dict(investment='investment_accounts', document='documents', reminder='reminders')[kind]
    active = root.run(f"""select count(*) from public.record_access_grants
        where record_id='{record}' and revoked_at is null""")
    visible = reader.run(f"select count(*) from public.{table} where id='{record}'")
    return active, visible


def blocked(writer, waiter):
    deadline = time.monotonic() + 6
    while time.monotonic() < deadline:
        if root.run(f"select {writer.pid}=any(pg_blocking_pids({waiter.pid}))") == 't':
            return
    raise AssertionError('expected a parent or membership lock wait')


baseline = sys.argv[1:] == ['--baseline']
for kind, record in [
    ('investment', account()),
    ('document', a.run(f"select public.create_document('{family}','Synthetic','other')")),
    ('reminder', a.run(f"select public.create_reminder('{family}','Synthetic','other',current_date)")),
]:
    a.run(privacy(record, 'shared', kind))
    a.run('begin; ' + privacy(record, 'private', kind))
    b.start(share(record, kind))
    if baseline:
        b.finish()
        a.run('commit')
    else:
        blocked(a, b)
        a.run('commit')
        b.finish('22023')
    private = state(record, kind)
    a.run(privacy(record, 'shared', kind))
    shared = state(record, kind)
    print(kind, 'private and reshared (active grants, visible rows)', private, shared, flush=True)
    assert private == ('1' if baseline else '0', '0')
    assert shared == (('1', '1') if baseline else ('0', '0'))
    if not baseline:
        a.run(share(record, kind))
        assert state(record, kind) == ('1', '1')
        a.run(privacy(record, 'private', kind))
        a.run(privacy(record, 'shared', kind))
        assert state(record, kind) == ('0', '0')

if baseline:
    sys.exit(0)


def race(first, second, expected='00000', writer=a, waiter=b, end='commit'):
    writer.run('begin; ' + first)
    waiter.start(second)
    blocked(writer, waiter)
    writer.run(end)
    return waiter.finish(expected)


def shared():
    r = account()
    a.run(privacy(r, 'shared'))
    return r


r = shared()
race(share(r), privacy(r, 'private'))
assert state(r) == ('0', '0')
race(privacy(r, 'shared'), share(r))
assert state(r) == ('1', '1')
gid = a.run(share(r))
revoke = f"select public.revoke_record_access('{gid}')"
race(share(r), revoke)
assert state(r) == ('0', '0')
race(share(r), share(r))
assert state(r) == ('1', '1')
gid = a.run(share(r))
race(f"select public.revoke_record_access('{gid}')", share(r))
assert state(r) == ('1', '1')
race(privacy(r, 'private'), privacy(r, 'shared'))
assert state(r) == ('0', '0')
race(privacy(r, 'private'), share(r), end='rollback')
assert state(r) == ('1', '1')
a.run('begin; ' + privacy(r, 'private'))
b.run("set lock_timeout='150ms'")
b.run(share(r), '55P03')
b.run('reset lock_timeout')
a.run('rollback')
assert state(r) == ('1', '1')
print('ordering, duplicate, revoke, rollback and lock timeout OK', flush=True)


def post(r, ref):
    return f"""select public.post_investment_event('{r}','{ref}',
        '{{"type":"deposit","amount":"10","date":"2021-01-01","reference":"{ref}"}}')"""


# A page sees either the original immutable history or an invalidated cursor.
paged = shared()
a.run(share(paged))
first = a.run(post(paged, 'page-first'))
second = a.run(post(paged, 'page-second'))
window = f"public.investment_page('{paged}',p_limit=>1)"
assert reader.run(f"select {window}->>'next'") == first
continuation = f"select public.investment_page('{paged}','{first}','{second}',1)->'events'->0->>'id'"
a.run('begin; ' + post(paged, 'page-third'))
assert reader.run(continuation) == second
a.run('commit')
reader.run(continuation, 'P0001')
a.run(privacy(paged, 'private'))
reader.run(continuation, '42501')
print('snapshot, concurrent append and access revocation OK', flush=True)

race(post(r, 'first'), privacy(r, 'private'), writer=reader)
race(privacy(r, 'shared'), share(r))
assert reader.run(f"select jsonb_array_length(public.investment_ledger('{r}'))") == '1'
race(privacy(r, 'private'), post(r, 'second'), '42501', waiter=reader)
assert reader.run(f"select jsonb_array_length(public.investment_ledger('{r}'))") == "0", state(r)
assert reader.run(f"select count(*) from public.investment_events where account_id='{r}'") == '0'
assert a.run(f"select jsonb_array_length(public.investment_ledger('{r}'))") == '1'
for reverse in [True, False]:
    r = shared()
    archive = f"select public.manage_investment_account('{r}',p_archive=>true)"
    if reverse:
        race(share(r), archive)
    else:
        race(archive, share(r), '42501')
    assert state(r) == ('0', '0')
    a.run(post(r, 'archived'), '42501')
print('financial writes and archive OK', flush=True)

other = user()
steward = Session()
steward.login(other)
second_member = join(other, steward)
for change_owner in [True, False]:
    for reverse in [True, False]:
        initial = second_member if change_owner else manager
        r = a.run(f"""select public.create_investment_account(
          '{family}','Synthetic','demat','INR','2020-01-01','{initial}')""")
        a.run(privacy(r, 'shared'))
        if change_owner:
            change = f"""select public.set_investment_owners('{r}',
                '[{{"member":"{manager}","share":"100"}}]')"""
        else:
            a.run(f"select public.manage_investment_account('{r}',p_manager=>'{second_member}')")
            change = f"select public.manage_investment_account('{r}',p_manager=>'{manager}')"
        if reverse:
            race(share(r), change, writer=steward)
            assert state(r) == ('1', '1')
        else:
            race(change, share(r), '42501', waiter=steward)
            assert state(r) == ('0', '0')
        steward.run(share(r), '42501')
print('owner removal and manager change OK', flush=True)

for reverse in [True, False]:
    r = shared()
    mid = root.run(f"""select id from public.family_memberships
        where member_id='{member}' and status='active'""")
    remove = f"select public.revoke_membership('{mid}')"
    if reverse:
        race(share(r), remove)
    else:
        race(remove, share(r), '42501')
    assert state(r) == ('0', '0')
    assert join(target, reader) == member
    assert state(r) == ('0', '0')
    a.run(share(r))
    assert state(r) == ('1', '1')
print('membership removal and rejoin OK', flush=True)

r = shared()
b.login(owner, 'aal1')
b.run(share(r), '42501')
b.login(owner)
root.run(f"update auth.mfa_factors set status='unverified' where user_id='{owner}'")
b.run(share(r), '42501')
root.run(f"update auth.mfa_factors set status='verified' where user_id='{owner}'")
foreign_family = reader.run("select public.create_family('Other','Other')")
foreign_member = root.run(f"select member_id from public.family_memberships where family_id='{foreign_family}'")
a.run(share(r, person=foreign_member), '42501')
private_id = reader.run(f"""select public.create_investment_account(
    '{family}','Synthetic','demat','INR','2020-01-01','{member}')""")
a.run(share(private_id, person=second_member), '42501')
assert state(r) == ('0', '0')
print('MFA, cross-family and Family Admin denial OK')

# Hold a membership removal open before a steward acts on an independent parent.
r = a.run(f"""select public.create_investment_account(
  '{family}','Synthetic','demat','INR','2020-01-01','{second_member}')""")
a.run(privacy(r, 'shared'))
mid = root.run(f"""select id from public.family_memberships
        where member_id='{second_member}' and status='active'""")
race(f"select public.revoke_membership('{mid}')", share(r), '42501', waiter=steward)
assert state(r) == ('0', '0')
assert join(other, steward) == second_member
a.run(share(r))
mid = root.run(f"""select id from public.family_memberships
        where member_id='{member}' and status='active'""")
race(f"select public.revoke_membership('{mid}')", post(r, 'removed'), '42501', waiter=reader)
assert state(r) == ('0', '0')
assert join(target, reader) == member
assert a.run(f"select jsonb_array_length(public.investment_ledger('{r}'))") == '0'

# Visibility before and after an explicit revoke, using a populated holding.
instrument = root.run(f"""select public.register_instrument(
    'Synthetic','indian_equity','equity','INR','synthetic','{uuid.uuid4()}','2020-01-01')""")
a.run(f"""select public.post_investment_event('{r}','opening',
    '{{"type":"opening_position","instrument":"{instrument}","date":"2021-01-01","quantity":"2"}}')""")
grant = a.run(share(r))
for count in ['1', '0']:
    for table in ['investment_holdings', 'investment_event_lines', 'investment_holding_owners',
                  'investment_events']:
        assert reader.run(f"select count(*) from public.{table} where account_id='{r}'") == count
    assert reader.run(f"""select count(*) from public.investment_accounts
        where id='{r}' and name ilike 'Synthetic%'""") == count
    assert reader.run(f"select jsonb_array_length(public.investment_ledger('{r}'))") == count
    if count == '1':
        a.run(f"select public.revoke_record_access('{grant}')")
print('steward and editor removal, populated visibility and search OK', flush=True)

# Deliberately compose TWO independent RPCs in opposite order per transaction.
# Ordinary one-record requests must never need such a cycle to serialize.
left, right = shared(), shared()
a.run('begin; ' + share(left))
b.run('begin; ' + share(right))
a.start(share(right))
blocked(b, a)
b.start(share(left))
for session in [a, b]:
    session.finish('40P01 00000')
assert {a.code, b.code} == {'40P01', '00000'}
for session in [a, b]:
    session.run('rollback' if session.code == '40P01' else 'commit')
for record in [left, right]:
    assert state(record) == ('1', '1')
    assert root.run(f"""select count(*) from public.audit_logs
        where target_id='{record}' and action='record_access.granted'""") == '1'
print('forced multi-request deadlock abort and atomic audit OK')
