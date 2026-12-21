import { useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { EnvironmentStrip } from './src/environment-strip';
import { AppNavigation } from './src/navigation';
import { MfaScreen } from './src/screens/MfaScreen';
import { SignInScreen } from './src/screens/SignInScreen';
import { clearVaultSecrets } from './src/document-secrets';
import { wipeVaultLocalState } from './src/document-native';
import { useAssurance, useMyFamilies, useSession } from './src/session';
import { supabase } from './src/supabase';
import { useTheme } from './src/theme';
import { WorkspaceProvider, type Workspace } from './src/workspace';

function Root() {
  const { c } = useTheme();
  const session = useSession();
  const [assuranceTick, setAssuranceTick] = useState(0);
  const assurance = useAssurance(session, assuranceTick);
  const protectedSession = assurance === 'protected';
  const userId = protectedSession ? session?.user.id : undefined;
  const email = session?.user.email ?? '';
  const { families, reload } = useMyFamilies(userId);

  const account = useMemo<Workspace['account']>(
    () =>
      userId
        ? {
            userId,
            email,
            families,
            reloadFamilies: reload,
            signOut: () => {
              clearVaultSecrets();
              void wipeVaultLocalState();
              void supabase?.auth.signOut();
            },
          }
        : null,
    [userId, email, families, reload],
  );

  if (supabase && (session === undefined || (session && assurance === undefined))) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: c.background,
        }}
      >
        <ActivityIndicator />
      </View>
    );
  }
  if (supabase && !session) return <SignInScreen />;
  if (supabase && session && (assurance === 'enroll' || assurance === 'challenge')) {
    return (
      <MfaScreen
        key={`${assurance}-${assuranceTick}`}
        mode={assurance}
        onVerified={() => setAssuranceTick((value) => value + 1)}
      />
    );
  }

  return (
    // Keyed by user so a different sign-in never sees the previous user's selection.
    <WorkspaceProvider key={userId ?? 'sample'} account={account}>
      <AppNavigation />
    </WorkspaceProvider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <EnvironmentStrip>
        <Root />
      </EnvironmentStrip>
      <StatusBar style="auto" />
    </SafeAreaProvider>
  );
}
