import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { OverviewScreen } from './src/screens/OverviewScreen';
import { SignInScreen } from './src/screens/SignInScreen';
import { useMyFamilies, useSession } from './src/session';
import { supabase } from './src/supabase';
import { useTheme } from './src/theme';

function Root() {
  const { c } = useTheme();
  const session = useSession();
  const families = useMyFamilies(session?.user.id);

  if (!supabase) return <OverviewScreen account={null} />;
  if (session === undefined) {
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
  if (!session) return <SignInScreen />;

  return (
    <OverviewScreen
      account={{
        email: session.user.email ?? '',
        families,
        onSignOut: () => void supabase?.auth.signOut(),
      }}
    />
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Root />
      <StatusBar style="auto" />
    </SafeAreaProvider>
  );
}
