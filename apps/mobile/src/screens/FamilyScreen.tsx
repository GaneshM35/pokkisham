import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ADMIN_PERMISSIONS, DATA_PERMISSIONS, PERMISSION_LABELS } from '@pokkisham/shared-types';
import {
  Avatar,
  Badge,
  Card,
  FamilySwitcher,
  Message,
  ScreenTitle,
  styles,
  WebOnlyNote,
} from '../components';
import { useFamilyDetails, type FamilyPerson } from '../family-data';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';

const ACCESS_RULES = [
  [
    'Private stays private.',
    'Private records are visible only to their legal owners and the person who manages them — not to Family Admins.',
  ],
  [
    'Admins manage, not read.',
    'Managing members, roles and settings is separate from seeing financial records.',
  ],
  [
    'Removing access keeps history.',
    'Records, joint-ownership shares and history are kept. Someone who rejoins reconnects to the same person.',
  ],
  [
    'Linking a login needs confirmation.',
    'A login linked to someone added without one does not see their private records until each record’s manager confirms.',
  ],
] as const;

export function FamilyScreen() {
  const { c } = useTheme();
  const { account, activeFamily, setActiveFamilyId } = useWorkspace();
  const { state, refreshing, refresh } = useFamilyDetails(activeFamily?.familyId, account?.userId);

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
        refreshControl={
          account ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined
        }
      >
        <ScreenTitle
          title="Family"
          subtitle={activeFamily ? `People in ${activeFamily.familyName}` : undefined}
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
              <>
                <Card title="Your access" subtitle={`Role: ${activeFamily.roleName}`}>
                  <PermissionGroup
                    title="Data"
                    keys={DATA_PERMISSIONS}
                    granted={state.details.myPermissions}
                  />
                  <View style={{ height: 12 }} />
                  <PermissionGroup
                    title="Administration"
                    keys={ADMIN_PERMISSIONS}
                    granted={state.details.myPermissions}
                  />
                </Card>

                <Card
                  title="People"
                  subtitle="Everyone who can own records here — with or without a login."
                >
                  <View style={{ gap: 14 }}>
                    {state.details.people.map((person) => (
                      <PersonRow key={person.id} person={person} />
                    ))}
                  </View>
                </Card>

                {state.details.pendingInvitations !== null && (
                  <Card title="Invitations">
                    <Message>
                      {state.details.pendingInvitations === 0
                        ? 'No pending invitations.'
                        : `${state.details.pendingInvitations} pending ${
                            state.details.pendingInvitations === 1 ? 'invitation' : 'invitations'
                          }.`}
                    </Message>
                  </Card>
                )}

                <WebOnlyNote>
                  Inviting people, changing roles and removing access are done on the Pokkisham web
                  app for now.
                </WebOnlyNote>
              </>
            )}

            <Card title="How access works">
              <View style={{ gap: 10 }}>
                {ACCESS_RULES.map(([title, body]) => (
                  <Text key={title} style={{ color: c.textMuted, fontSize: 13, lineHeight: 19 }}>
                    <Text style={{ color: c.text, fontWeight: '600' }}>{title} </Text>
                    {body}
                  </Text>
                ))}
              </View>
            </Card>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function PersonRow({ person }: { person: FamilyPerson }) {
  const { c } = useTheme();
  const access = person.roleName ?? (person.hasLogin ? 'Access removed' : 'No login');
  return (
    <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
      <Avatar name={person.name} />
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          <Text style={{ color: c.text, fontSize: 14, fontWeight: '500' }}>{person.name}</Text>
          {person.isMe && <Badge label="You" tone="primary" />}
        </View>
        <Text style={{ color: c.textMuted, fontSize: 12 }}>
          {[person.relationship, access].filter(Boolean).join(' · ')}
        </Text>
        {person.ownerAccessPending && (
          <View style={{ flexDirection: 'row' }}>
            <Badge label="Owner access awaits confirmation" tone="warning" />
          </View>
        )}
      </View>
    </View>
  );
}

function PermissionGroup({
  title,
  keys,
  granted,
}: {
  title: string;
  keys: readonly (keyof typeof PERMISSION_LABELS)[];
  granted: readonly string[];
}) {
  const { c } = useTheme();
  const mine = keys.filter((k) => granted.includes(k));
  return (
    <View style={{ gap: 6 }}>
      <Text style={[styles.statLabel, { color: c.textMuted }]}>{title}</Text>
      {mine.length === 0 ? (
        <Message>None</Message>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {mine.map((k) => (
            <Badge key={k} label={PERMISSION_LABELS[k]} />
          ))}
        </View>
      )}
    </View>
  );
}
