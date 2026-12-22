import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { RoleSummary } from '@pokkisham/business-logic';
import {
  ADMIN_PERMISSIONS,
  DATA_PERMISSIONS,
  PERMISSION_LABELS,
  auditLabel,
  type Permission,
} from '@pokkisham/shared-types';
import { AuthenticatorSettings } from '../authenticator-settings';
import { Badge, Card, FamilySwitcher, Message, ScreenTitle, styles } from '../components';
import { loadAuditLog, loadProfileName, useLoader, type FamilyDetails } from '../family-data';
import { loadFamilyReminderSettings } from '../reminder-data';
import { Button, Section } from '../forms';
import type { MobileFamily } from '../session';
import {
  CustomRoleForm,
  FamilyReminderSettingsForm,
  FamilySettingsForm,
  PasswordResetLinkForm,
  ProfileForm,
} from '../settings-forms';
import { useTheme } from '../theme';
import { useActiveFamilyDetails } from '../use-family';

const TIME_FORMAT = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});

export function SettingsScreen() {
  const { c } = useTheme();
  const { account, activeFamily, setActiveFamilyId, state, refreshing, refresh, reloadAll } =
    useActiveFamilyDetails();
  const profile = useLoader(account?.userId ?? null, loadProfileName);

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: c.background }}
      edges={['top', 'left', 'right']}
    >
      <ScrollView
        contentContainerStyle={styles.screen}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          account ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                account.reloadFamilies();
                profile.refresh(true);
                refresh();
              }}
            />
          ) : undefined
        }
      >
        <ScreenTitle title="Settings" />

        {!account ? (
          <Card>
            <Message>
              Supabase is not configured, so sign-in is unavailable and the app shows sample data
              only.
            </Message>
          </Card>
        ) : (
          <>
            <Card title="Your account" subtitle={account.email}>
              <View style={{ gap: 20 }}>
                {profile.state.status === 'ready' ? (
                  <ProfileForm
                    key={profile.state.data}
                    userId={account.userId}
                    displayName={profile.state.data}
                    onDone={() => profile.refresh(true)}
                  />
                ) : profile.state.status === 'error' ? (
                  <Message>Could not load your profile. Pull down to try again.</Message>
                ) : (
                  <ActivityIndicator />
                )}
                <View style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: 16 }}>
                  <Section title="Password">
                    <Text style={{ color: c.textMuted, fontSize: 12 }}>
                      For security, password changes go through a link sent to your email.
                    </Text>
                    <PasswordResetLinkForm email={account.email} />
                  </Section>
                </View>
                <View style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: 16 }}>
                  <Section title="Authenticator">
                    <Text style={{ color: c.textMuted, fontSize: 12 }}>
                      A second authenticator is recommended. Family Admins cannot reset it.
                    </Text>
                    <AuthenticatorSettings />
                  </Section>
                </View>
                <View style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: 16 }}>
                  <Button variant="danger" icon="log-out-outline" onPress={account.signOut}>
                    Sign out
                  </Button>
                </View>
              </View>
            </Card>

            {account.families === null ? (
              <ActivityIndicator />
            ) : !activeFamily ? (
              <Card title="Workspace">
                <Message>
                  No family workspaces yet. Create one or accept an invitation on the web app.
                </Message>
              </Card>
            ) : (
              <>
                <FamilySwitcher
                  families={account.families}
                  activeId={activeFamily.familyId}
                  onSelect={setActiveFamilyId}
                />
                {state.status === 'loading' && <ActivityIndicator />}
                {state.status === 'error' && (
                  <Card>
                    <Message>Could not load this family. Pull down to try again.</Message>
                  </Card>
                )}
                {state.status === 'ready' && (
                  <WorkspaceSettings
                    family={activeFamily}
                    details={state.data}
                    onChanged={reloadAll}
                  />
                )}
              </>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function WorkspaceSettings({
  family,
  details,
  onChanged,
}: {
  family: MobileFamily;
  details: FamilyDetails;
  onChanged: () => void;
}) {
  const { c } = useTheme();
  const permissions = details.myPermissions;

  return (
    <>
      <Card title="Workspace" subtitle={`${family.familyName} · your role: ${family.roleName}`}>
        {permissions.includes('manage_family') ? (
          <FamilySettingsForm
            key={`${family.familyId}:${family.familyName}:${family.baseCurrency}`}
            familyId={family.familyId}
            familyName={family.familyName}
            baseCurrency={family.baseCurrency}
            onDone={onChanged}
          />
        ) : (
          <Message>
            Only members with the workspace settings permission can change these. Base currency:{' '}
            {family.baseCurrency}.
          </Message>
        )}
      </Card>

      <ReminderSettingsCard
        familyId={family.familyId}
        canManage={permissions.includes('manage_family')}
      />

      <Card
        title="Roles and permissions"
        subtitle="Data permissions apply only to records a person can already see. Administration permissions never reveal anyone’s records."
      >
        <View>
          {details.roles.map((role, i) => (
            <RolePermissions key={role.id} role={role} first={i === 0} />
          ))}
        </View>
        {permissions.includes('manage_roles') && (
          <View
            style={{ marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: c.border }}
          >
            <Section title="Create a custom role">
              <CustomRoleForm
                familyId={family.familyId}
                myPermissions={permissions}
                onDone={onChanged}
              />
            </Section>
          </View>
        )}
      </Card>

      {permissions.includes('view_audit_log') && (
        <AuditLogCard familyId={family.familyId} details={details} />
      )}
    </>
  );
}

function ReminderSettingsCard({ familyId, canManage }: { familyId: string; canManage: boolean }) {
  const settings = useLoader(familyId, loadFamilyReminderSettings);
  return (
    <Card
      title="Reminder notices"
      subtitle="Family timezone, due-soon window and in-app notice schedule. Notices never include private titles."
    >
      {settings.state.status === 'loading' ? (
        <ActivityIndicator />
      ) : settings.state.status === 'error' ? (
        <Message>Could not load reminder settings.</Message>
      ) : canManage ? (
        <FamilyReminderSettingsForm
          key={`${familyId}:${settings.state.data.timezone}:${settings.state.data.noticeHour}`}
          familyId={familyId}
          timezone={settings.state.data.timezone}
          dueSoonDays={settings.state.data.dueSoonDays}
          noticeHour={settings.state.data.noticeHour}
          noticeOffsets={settings.state.data.noticeOffsets}
          onDone={() => settings.refresh(true)}
        />
      ) : (
        <Message>
          Timezone {settings.state.data.timezone}. Due soon within {settings.state.data.dueSoonDays}{' '}
          days. Notices after {settings.state.data.noticeHour}:00. Only members with the workspace
          settings permission can change these.
        </Message>
      )}
    </Card>
  );
}

function RolePermissions({ role, first }: { role: RoleSummary; first: boolean }) {
  const { c } = useTheme();
  const groups: [string, readonly Permission[]][] = [
    ['Data', DATA_PERMISSIONS],
    ['Administration', ADMIN_PERMISSIONS],
  ];
  return (
    <View
      style={{
        gap: 8,
        paddingVertical: 12,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: c.border,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>{role.name}</Text>
        {role.isCustom && <Badge label="Custom" />}
      </View>
      {groups.map(([title, keys]) => (
        <View key={title} style={{ gap: 4 }}>
          <Text style={[styles.statLabel, { color: c.textSubtle }]}>{title}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 }}>
            {keys.map((p) => {
              const has = role.permissions.includes(p);
              return (
                <View
                  key={p}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                  accessible
                  accessibilityLabel={`${PERMISSION_LABELS[p]}: ${has ? 'yes' : 'no'}`}
                >
                  <Ionicons
                    name={has ? 'checkmark' : 'remove'}
                    size={14}
                    color={has ? c.primary : c.textSubtle}
                  />
                  <Text style={{ color: has ? c.text : c.textSubtle, fontSize: 12 }}>
                    {PERMISSION_LABELS[p]}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

function AuditLogCard({ familyId, details }: { familyId: string; details: FamilyDetails }) {
  const { c } = useTheme();
  const audit = useLoader(familyId, loadAuditLog);
  const nameByUser = new Map(
    details.people.flatMap((p) => (p.linkedUserId ? [[p.linkedUserId, p.name] as const] : [])),
  );

  return (
    <Card
      title="Audit log"
      subtitle="Administrative actions in this workspace (latest 50). Entries cannot be edited or deleted."
    >
      {audit.state.status === 'loading' && <ActivityIndicator />}
      {audit.state.status === 'error' && <Message>Could not load the audit log.</Message>}
      {audit.state.status === 'ready' && (
        <View>
          {audit.state.data.map((entry, i) => (
            <View
              key={entry.id}
              style={{
                gap: 2,
                paddingVertical: 10,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: c.border,
              }}
            >
              <Text style={{ color: c.text, fontSize: 13 }}>
                <Text style={{ fontWeight: '600' }}>
                  {(entry.actorUserId && nameByUser.get(entry.actorUserId)) ?? 'Someone'}
                </Text>{' '}
                {auditLabel(entry.action)}
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 12 }}>
                {TIME_FORMAT.format(new Date(entry.createdAt))}
              </Text>
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}
