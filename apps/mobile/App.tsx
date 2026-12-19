import { useMemo } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { EnvironmentStrip } from './src/environment-strip';
import { AppNavigation } from './src/navigation';
import { SignInScreen } from './src/screens/SignInScreen';
import { useMyFamilies, useSession } from './src/session';
import { supabase } from './src/supabase';
import { useTheme } from './src/theme';
import { WorkspaceProvider, type Workspace } from './src/workspace';

function Root() {
  const { c } = useTheme();
  const session = useSession();
  const userId = session?.user.id;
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
            signOut: () => void supabase?.auth.signOut(),
          }
        : null,
    [userId, email, families, reload],
  );

  if (supabase && session === undefined) {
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
