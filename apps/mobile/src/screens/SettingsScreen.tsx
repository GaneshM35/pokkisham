import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { Card, FamilySwitcher, Message, ScreenTitle, styles, WebOnlyNote } from '../components';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';

export function SettingsScreen() {
  const { c } = useTheme();
  const { account, activeFamily, setActiveFamilyId } = useWorkspace();

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: c.background }}
      edges={['top', 'left', 'right']}
    >
      <ScrollView contentContainerStyle={styles.screen}>
        <ScreenTitle title="Settings" />

        {account ? (
          <>
            <Card title="Your account" subtitle={account.email}>
              <Pressable
                onPress={account.signOut}
                accessibilityRole="button"
                style={{
                  height: 42,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: c.border,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ color: c.negative, fontSize: 14, fontWeight: '500' }}>Sign out</Text>
              </Pressable>
            </Card>

            <Card title="Workspace">
              {account.families === null ? (
                <Message>Loading families…</Message>
              ) : !activeFamily ? (
                <Message>
                  No family workspaces yet. Create one or accept an invitation on the web app.
                </Message>
              ) : (
                <View style={{ gap: 12 }}>
                  <FamilySwitcher
                    families={account.families}
                    activeId={activeFamily.familyId}
                    onSelect={setActiveFamilyId}
                  />
                  <Row label="Family" value={activeFamily.familyName} />
                  <Row label="Your role" value={activeFamily.roleName} />
                  <Row label="Base currency" value={activeFamily.baseCurrency} />
                </View>
              )}
            </Card>

            <WebOnlyNote>
              Your profile, password, workspace settings, custom roles and the audit log are managed
              on the Pokkisham web app for now.
            </WebOnlyNote>
          </>
        ) : (
          <Card>
            <Message>
              Supabase is not configured, so sign-in is unavailable and the app shows sample data
              only.
            </Message>
          </Card>
        )}

        <Card title="About">
          <View style={{ gap: 12 }}>
            <Row label="Version" value={Constants.expoConfig?.version ?? 'unknown'} />
            <Row label="Supabase" value={account ? 'Configured' : 'Not configured'} />
          </View>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
      <Text style={{ color: c.textMuted, fontSize: 13 }}>{label}</Text>
      <Text
        style={{
          color: c.text,
          fontSize: 13,
          fontWeight: '500',
          flexShrink: 1,
          textAlign: 'right',
        }}
      >
        {value}
      </Text>
    </View>
  );
}
