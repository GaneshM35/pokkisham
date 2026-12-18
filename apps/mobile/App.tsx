import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { OverviewScreen } from './src/screens/OverviewScreen';

export default function App() {
  return (
    <SafeAreaProvider>
      <OverviewScreen />
      <StatusBar style="auto" />
    </SafeAreaProvider>
  );
}
