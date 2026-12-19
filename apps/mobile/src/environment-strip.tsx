import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { environmentNotice } from '@pokkisham/validation';
import { appEnvironment } from './config';
import { useTheme } from './theme';

/**
 * Non-production builds show a warning above every screen. The strip takes the
 * top safe-area inset, so screens below it are told there is none left.
 */
export function EnvironmentStrip({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const notice = environmentNotice(appEnvironment);
  if (!notice) return children;
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <View
        accessibilityRole="summary"
        style={{
          paddingTop: insets.top + 4,
          paddingBottom: 5,
          paddingHorizontal: 16,
          backgroundColor: c.warningSoft,
          borderBottomWidth: 1,
          borderBottomColor: c.warning + '4d',
        }}
      >
        <Text style={{ color: c.text, fontSize: 11, fontWeight: '500', textAlign: 'center' }}>
          {notice}
        </Text>
      </View>
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
        {children}
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}
