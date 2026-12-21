import { useEffect, useMemo } from 'react';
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
import { DocumentCreateScreen } from './screens/DocumentCreateScreen';
import { DocumentDetailScreen } from './screens/DocumentDetailScreen';
import { DocumentEditScreen } from './screens/DocumentEditScreen';
import { DocumentShareScreen } from './screens/DocumentShareScreen';
import { DocumentsHomeScreen } from './screens/DocumentsHomeScreen';
import { FamilyScreen } from './screens/FamilyScreen';
import { MODULE_ICONS, ModuleScreen, MoreScreen } from './screens/MoreScreens';
import { OverviewScreen } from './screens/OverviewScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { wipeVaultLocalState } from './document-native';
import { useTheme } from './theme';
import { useWorkspace } from './workspace';

export type DocumentsStackParams = {
  DocumentsHome: undefined;
  DocumentCreate: undefined;
  DocumentDetail: { documentId: string };
  DocumentEdit: { documentId: string };
  DocumentShare: { documentId: string };
};
type MoreStackParams = { MoreList: undefined; Module: { id: AppModuleId } };
type TabParams = {
  Overview: undefined;
  Documents: undefined;
  Family: undefined;
  More: undefined;
  Settings: undefined;
};

const Tabs = createBottomTabNavigator<TabParams>();
const MoreStack = createNativeStackNavigator<MoreStackParams>();
const DocumentsStack = createNativeStackNavigator<DocumentsStackParams>();

const TAB_ICONS: Record<keyof TabParams, keyof typeof Ionicons.glyphMap> = {
  Overview: MODULE_ICONS.overview,
  Documents: MODULE_ICONS.documents,
  Family: MODULE_ICONS.family,
  More: 'grid-outline',
  Settings: MODULE_ICONS.settings,
};

function DocumentsNavigator() {
  const { activeFamily } = useWorkspace();
  useEffect(() => {
    void wipeVaultLocalState();
  }, [activeFamily?.familyId]);

  return (
    <DocumentsStack.Navigator>
      <DocumentsStack.Screen
        name="DocumentsHome"
        component={DocumentsHomeScreen}
        options={{ headerShown: false }}
      />
      <DocumentsStack.Screen
        name="DocumentCreate"
        component={DocumentCreateScreen}
        options={{ title: 'Add document' }}
      />
      <DocumentsStack.Screen
        name="DocumentDetail"
        component={DocumentDetailScreen}
        options={{ title: 'Document' }}
      />
      <DocumentsStack.Screen
        name="DocumentEdit"
        component={DocumentEditScreen}
        options={{ title: 'Edit document' }}
      />
      <DocumentsStack.Screen
        name="DocumentShare"
        component={DocumentShareScreen}
        options={{ title: 'Sharing' }}
      />
    </DocumentsStack.Navigator>
  );
}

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
        <Tabs.Screen name="Documents" component={DocumentsNavigator} />
        <Tabs.Screen name="Family" component={FamilyScreen} />
        <Tabs.Screen name="More" component={MoreNavigator} />
        <Tabs.Screen name="Settings" component={SettingsScreen} />
      </Tabs.Navigator>
    </NavigationContainer>
  );
}
