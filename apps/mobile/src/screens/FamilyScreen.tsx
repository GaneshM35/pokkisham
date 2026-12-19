import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { assignableRoles, formatDate } from '@pokkisham/business-logic';
import { Avatar, Badge, Card, FamilySwitcher, Message, ScreenTitle, styles } from '../components';
import type { FamilyDetails, FamilyPerson } from '../family-data';
import {
  AddPersonForm,
  InviteForm,
  LeaveFamilyButton,
  RevokeAccessButton,
  RevokeInvitationButton,
  RoleSelect,
} from '../family-forms';
import { useTheme } from '../theme';
import { useActiveFamilyDetails } from '../use-family';

export function FamilyScreen() {
  const { c } = useTheme();
  const { account, activeFamily, setActiveFamilyId, state, refreshing, refresh, reloadAll } =
    useActiveFamilyDetails();

  const onRefresh = () => {
    account?.reloadFamilies();
    refresh();
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: c.background }}
      edges={['top', 'left', 'right']}
    >
      <ScrollView
        contentContainerStyle={styles.screen}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          account ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined
        }
      >
        <ScreenTitle
          title="Family"
          subtitle={
            activeFamily
              ? `People in ${activeFamily.familyName}, their access and pending invitations.`
              : undefined
          }
        />

        {!account ? (
          <Card>
            <Message>
              Supabase is not configured, so there is no family workspace to show. Add the
              EXPO_PUBLIC_SUPABASE_* values to apps/mobile/.env and restart Expo.
            </Message>
          </Card>
        ) : account.families === null ? (
          <ActivityIndicator style={{ marginTop: 24 }} />
        ) : !activeFamily ? (
          <Card>
            <Message>
              You are not part of a family workspace yet. Create one or accept an invitation on the
              Pokkisham web app, then pull down here to refresh.
            </Message>
          </Card>
        ) : (
          <>
            <FamilySwitcher
              families={account.families}
              activeId={activeFamily.familyId}
              onSelect={setActiveFamilyId}
            />
            {state.status === 'loading' && <ActivityIndicator style={{ marginTop: 24 }} />}
            {state.status === 'error' && (
              <Card>
                <Message>Could not load this family. Pull down to try again.</Message>
              </Card>
            )}
            {state.status === 'ready' && (
              <FamilyContent
                details={state.data}
                familyId={activeFamily.familyId}
                familyName={activeFamily.familyName}
                userId={account.userId}
                onChanged={reloadAll}
              />
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function FamilyContent({
  details,
  familyId,
  familyName,
  userId,
  onChanged,
}: {
  details: FamilyDetails;
  familyId: string;
  familyName: string;
  userId: string;
  onChanged: () => void;
}) {
  const { c } = useTheme();
  const canManage = details.myPermissions.includes('manage_members');
  const roleById = new Map(details.roles.map((r) => [r.id, r]));
  const peopleById = new Map(details.people.map((p) => [p.id, p]));
  const grantable = assignableRoles(details.roles, details.myPermissions).map(({ id, name }) => ({
    id,
    name,
  }));
  const linkablePeople = details.people
    .filter((p) => !p.membershipId)
    .map((p) => ({ id: p.id, name: p.name }));

  return (
    <>
      <Card title="People" subtitle="Everyone who can own records here — with or without a login.">
        <View>
          {details.people.map((person, i) => {
            const role = person.roleId ? roleById.get(person.roleId) : undefined;
            const isMe = person.linkedUserId === userId;
            const canAct = canManage && person.membershipId && !isMe;
            return (
              <View
                key={person.id}
                style={{
                  gap: 10,
                  paddingVertical: 12,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: c.border,
                }}
              >
                <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                  <Avatar name={person.name} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <Text style={{ color: c.text, fontSize: 14, fontWeight: '500' }}>
                        {person.name}
                      </Text>
                      {isMe && <Badge label="You" tone="primary" />}
                      {person.ownerAccessPending && (
                        <Badge label="Owner access awaits confirmation" />
                      )}
                    </View>
                    <Text style={{ color: c.textMuted, fontSize: 12 }}>
                      {[person.relationship, accessLabel(role?.name, person)]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                </View>
                {canAct && person.membershipId && (
                  <View
                    style={{
                      flexDirection: 'row',
                      flexWrap: 'wrap',
                      gap: 8,
                      alignItems: 'flex-start',
                      marginLeft: 48,
                    }}
                  >
                    {person.roleId && grantable.some((r) => r.id === person.roleId) ? (
                      <RoleSelect
                        membershipId={person.membershipId}
                        currentRoleId={person.roleId}
                        roles={grantable}
                        personName={person.name}
                        onDone={onChanged}
                      />
                    ) : (
                      <Badge label={role?.name ?? ''} />
                    )}
                    <RevokeAccessButton
                      membershipId={person.membershipId}
                      personName={person.name}
                      onDone={onChanged}
                    />
                  </View>
                )}
                {isMe && (
                  <View style={{ marginLeft: 48 }}>
                    <LeaveFamilyButton
                      familyId={familyId}
                      familyName={familyName}
                      onDone={onChanged}
                    />
                  </View>
                )}
              </View>
            );
          })}
        </View>
      </Card>

      <HowAccessWorks />

      {canManage && (
        <>
          <Card
            title="Invite someone"
            subtitle="Creates a single-use link for one email address. Email delivery is not automated yet — share the link yourself."
          >
            <InviteForm
              familyId={familyId}
              roles={grantable}
              linkablePeople={linkablePeople}
              onDone={onChanged}
            />
          </Card>

          <Card
            title="Pending invitations"
            subtitle={details.invitations.length ? undefined : 'None right now.'}
          >
            {details.invitations.length > 0 && (
              <View>
                {details.invitations.map((inv, i) => (
                  <View
                    key={inv.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      paddingVertical: 10,
                      borderTopWidth: i === 0 ? 0 : 1,
                      borderTopColor: c.border,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={{ color: c.text, fontSize: 14, fontWeight: '500' }}
                        numberOfLines={1}
                      >
                        {inv.email}
                      </Text>
                      <Text style={{ color: c.textMuted, fontSize: 12 }}>
                        {inv.memberId ? peopleById.get(inv.memberId)?.name : inv.newMemberName} ·{' '}
                        {roleById.get(inv.roleId)?.name} · expires{' '}
                        {formatDate(inv.expiresAt.slice(0, 10))}
                      </Text>
                    </View>
                    {grantable.some((r) => r.id === inv.roleId) && (
                      <RevokeInvitationButton invitationId={inv.id} onDone={onChanged} />
                    )}
                  </View>
                ))}
              </View>
            )}
          </Card>

          <Card
            title="Add a person without a login"
            subtitle="For children or elders whose records someone else manages. They can be legal owners, and can be invited later."
          >
            <AddPersonForm familyId={familyId} onDone={onChanged} />
          </Card>
        </>
      )}
    </>
  );
}

function HowAccessWorks() {
  const { c } = useTheme();
  const rules: [string, string][] = [
    [
      'Private stays private.',
      'Records marked private are visible only to their legal owners and the person who manages them — not to Family Admins.',
    ],
    [
      'Admins manage, not read.',
      'Managing members, roles and settings is separate from seeing financial records.',
    ],
    [
      'Removing access keeps history.',
      'When someone’s access is removed, their records, joint-ownership shares and history are kept. If they rejoin, they reconnect to the same person.',
    ],
    [
      'Linking a login needs confirmation.',
      'When a login is linked to someone who was added without one, it does not see their private records until the person who manages each record confirms the link.',
    ],
    [
      'One login, many families.',
      'The same account can belong to several family workspaces with a different role in each.',
    ],
  ];
  return (
    <Card title="How access works">
      <View style={{ gap: 10 }}>
        {rules.map(([title, body], i) => (
          <View key={title} style={{ flexDirection: 'row', gap: 8 }}>
            {i === 0 && (
              <Ionicons
                name="lock-closed-outline"
                size={15}
                color={c.primary}
                style={{ marginTop: 2 }}
              />
            )}
            <Text style={{ flex: 1, color: c.textMuted, fontSize: 13, lineHeight: 19 }}>
              <Text style={{ color: c.text, fontWeight: '600' }}>{title} </Text>
              {body}
            </Text>
          </View>
        ))}
        <Text style={{ color: c.textSubtle, fontSize: 12 }}>
          These rules are enforced by the database for every app and API, not only on this screen.
        </Text>
      </View>
    </Card>
  );
}

function accessLabel(roleName: string | undefined, person: FamilyPerson) {
  if (person.membershipId) return roleName;
  return person.linkedUserId ? 'Access removed' : 'No login';
}
