import { useMemo } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  type Theme as NavigationTheme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { APP_MODULES, type AppModuleId } from '@pokkisham/shared-types';
import { FamilyScreen } from './screens/FamilyScreen';
import { MODULE_ICONS, ModuleScreen, MoreScreen } from './screens/MoreScreens';
import { OverviewScreen } from './screens/OverviewScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { useTheme } from './theme';

type MoreStackParams = { MoreList: undefined; Module: { id: AppModuleId } };
type TabParams = {
  Overview: undefined;
  Family: undefined;
  More: undefined;
  Settings: undefined;
};

const Tabs = createBottomTabNavigator<TabParams>();
const MoreStack = createNativeStackNavigator<MoreStackParams>();

const TAB_ICONS: Record<keyof TabParams, keyof typeof Ionicons.glyphMap> = {
  Overview: MODULE_ICONS.overview,
  Family: MODULE_ICONS.family,
  More: 'grid-outline',
  Settings: MODULE_ICONS.settings,
};

function MoreNavigator() {
  return (
    <MoreStack.Navigator>
      <MoreStack.Screen name="MoreList" options={{ title: 'More' }}>
        {({ navigation }) => <MoreScreen onOpen={(id) => navigation.navigate('Module', { id })} />}
      </MoreStack.Screen>
      <MoreStack.Screen
        name="Module"
        options={({ route }) => ({
          title: APP_MODULES.find((m) => m.id === route.params.id)?.label ?? '',
        })}
      >
        {({ route }) => <ModuleScreen id={route.params.id} />}
      </MoreStack.Screen>
    </MoreStack.Navigator>
  );
}

export function AppNavigation() {
  const { scheme, c } = useTheme();
  const theme = useMemo<NavigationTheme>(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: c.primary,
        background: c.background,
        card: c.surface,
        text: c.text,
        border: c.border,
        notification: c.accent,
      },
    };
  }, [scheme, c]);

  return (
    <NavigationContainer theme={theme}>
      <Tabs.Navigator
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarActiveTintColor: c.primary,
          tabBarInactiveTintColor: c.textSubtle,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name={TAB_ICONS[route.name]} size={size} color={color} />
          ),
        })}
      >
        <Tabs.Screen name="Overview" component={OverviewScreen} />
        <Tabs.Screen name="Family" component={FamilyScreen} />
        <Tabs.Screen name="More" component={MoreNavigator} />
        <Tabs.Screen name="Settings" component={SettingsScreen} />
      </Tabs.Navigator>
    </NavigationContainer>
  );
}
