import type { Metadata } from 'next';
import { LockKeyhole } from 'lucide-react';
import { formatDate } from '@pokkisham/business-logic';
import {
  AddPersonForm,
  InviteForm,
  LeaveFamilyButton,
  RevokeAccessButton,
  RevokeInvitationButton,
  RoleSelectForm,
} from '@/components/family/member-forms';
import { InitialAvatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { assignableRoles, loadFamilyRoles } from '@/lib/family-data';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireWorkspace } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Family' };

export default async function FamilyPage() {
  const { user, active, permissions } = await requireWorkspace();
  const familyId = active.familyId;
  const canManage = permissions.has('manage_members');
  const supabase = await createSupabaseServerClient();

  const [people, memberships, roles, invitations] = await Promise.all([
    supabase
      .from('family_members')
      .select('id, display_name, relationship, linked_user_id, owner_access_pending')
      .eq('family_id', familyId)
      .order('created_at'),
    supabase
      .from('family_memberships')
      .select('id, member_id, user_id, role_id')
      .eq('family_id', familyId)
      .eq('status', 'active'),
    loadFamilyRoles(familyId),
    canManage
      ? supabase
          .from('family_invitations')
          .select('id, email, role_id, expires_at, member_id, new_member_display_name')
          .eq('family_id', familyId)
          .is('accepted_at', null)
          .is('revoked_at', null)
          .gt('expires_at', new Date().toISOString())
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [] as never[] }),
  ]);

  const roleById = new Map(roles.map((r) => [r.id, r]));
  const membershipByMember = new Map((memberships.data ?? []).map((m) => [m.member_id, m]));
  const peopleById = new Map((people.data ?? []).map((p) => [p.id, p]));
  const grantable = assignableRoles(roles, permissions).map(({ id, name }) => ({ id, name }));
  const linkablePeople = (people.data ?? [])
    .filter((p) => !membershipByMember.has(p.id))
    .map((p) => ({ id: p.id, name: p.display_name }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Family"
        description={`People in ${active.familyName}, their access and pending invitations.`}
      />

      <div className="grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader
            title="People"
            description="Everyone who can own records here — with or without a login."
          />
          <CardBody className="pt-2">
            <ul className="divide-y divide-border">
              {(people.data ?? []).map((person) => {
                const membership = membershipByMember.get(person.id);
                const role = membership ? roleById.get(membership.role_id) : undefined;
                const isMe = person.linked_user_id === user.id;
                const canAct = canManage && membership && !isMe;
                return (
                  <li key={person.id} className="flex flex-wrap items-center gap-3 py-3">
                    <InitialAvatar name={person.display_name} />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        <span className="truncate">{person.display_name}</span>
                        {isMe && <Badge variant="primary">You</Badge>}
                        {person.owner_access_pending && (
                          <Badge>Owner access awaits confirmation</Badge>
                        )}
                      </p>
                      <p className="text-xs text-text-muted">
                        {[person.relationship, accessLabel(role?.name, membership, person)]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    {canAct && membership && (
                      <div className="flex items-start gap-2">
                        {grantable.some((r) => r.id === membership.role_id) ? (
                          <RoleSelectForm
                            membershipId={membership.id}
                            currentRoleId={membership.role_id}
                            roles={grantable}
                            personName={person.display_name}
                          />
                        ) : (
                          <Badge>{role?.name}</Badge>
                        )}
                        <RevokeAccessButton
                          membershipId={membership.id}
                          personName={person.display_name}
                        />
                      </div>
                    )}
                    {isMe && (
                      <LeaveFamilyButton familyId={familyId} familyName={active.familyName} />
                    )}
                  </li>
                );
              })}
            </ul>
          </CardBody>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="How access works" />
          <CardBody className="space-y-3 text-sm text-text-muted">
            <p className="flex gap-2.5">
              <LockKeyhole className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span>
                <span className="font-medium text-text">Private stays private.</span> Records marked
                private are visible only to their legal owners and the person who manages them — not
                to Family Admins.
              </span>
            </p>
            <p>
              <span className="font-medium text-text">Admins manage, not read.</span> Managing
              members, roles and settings is separate from seeing financial records.
            </p>
            <p>
              <span className="font-medium text-text">Removing access keeps history.</span> When
              someone’s access is removed, their records, joint-ownership shares and history are
              kept. If they rejoin, they reconnect to the same person.
            </p>
            <p>
              <span className="font-medium text-text">Linking a login needs confirmation.</span>{' '}
              When a login is linked to someone who was added without one, it does not see their
              private records until the person who manages each record confirms the link.
            </p>
            <p>
              <span className="font-medium text-text">One login, many families.</span> The same
              account can belong to several family workspaces with a different role in each.
            </p>
            <p className="text-xs text-text-subtle">
              These rules are enforced by the database for every app and API, not only on this
              screen.
            </p>
          </CardBody>
        </Card>
      </div>

      {canManage && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader
              title="Invite someone"
              description="Creates a single-use link for one email address. Email delivery is not automated yet — share the link yourself."
            />
            <CardBody>
              <InviteForm familyId={familyId} roles={grantable} linkablePeople={linkablePeople} />
            </CardBody>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader
                title="Pending invitations"
                description={invitations.data?.length ? undefined : 'None right now.'}
              />
              {Boolean(invitations.data?.length) && (
                <CardBody className="pt-2">
                  <ul className="divide-y divide-border">
                    {(invitations.data ?? []).map((inv) => (
                      <li key={inv.id} className="flex items-center gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{inv.email}</p>
                          <p className="text-xs text-text-muted">
                            {inv.member_id
                              ? peopleById.get(inv.member_id)?.display_name
                              : inv.new_member_display_name}{' '}
                            · {roleById.get(inv.role_id)?.name} · expires{' '}
                            {formatDate(inv.expires_at.slice(0, 10))}
                          </p>
                        </div>
                        {grantable.some((r) => r.id === inv.role_id) && (
                          <RevokeInvitationButton invitationId={inv.id} />
                        )}
                      </li>
                    ))}
                  </ul>
                </CardBody>
              )}
            </Card>

            <Card>
              <CardHeader
                title="Add a person without a login"
                description="For children or elders whose records someone else manages. They can be legal owners, and can be invited later."
              />
              <CardBody>
                <AddPersonForm familyId={familyId} />
              </CardBody>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function accessLabel(
  roleName: string | undefined,
  membership: unknown,
  person: { linked_user_id: string | null },
) {
  if (membership) return roleName;
  return person.linked_user_id ? 'Access removed' : 'No login';
}
