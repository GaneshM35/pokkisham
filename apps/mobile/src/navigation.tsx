import { useEffect, useMemo } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  type NavigatorScreenParams,
  type Theme as NavigationTheme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { APP_MODULES, type AppModuleId } from '@pokkisham/shared-types';
import { InvestmentsScreen } from './screens/InvestmentsScreen';
import { CalendarHomeScreen } from './screens/CalendarHomeScreen';
import { DocumentCreateScreen } from './screens/DocumentCreateScreen';
import { DocumentDetailScreen } from './screens/DocumentDetailScreen';
import { DocumentEditScreen } from './screens/DocumentEditScreen';
import { DocumentShareScreen } from './screens/DocumentShareScreen';
import { DocumentsHomeScreen } from './screens/DocumentsHomeScreen';
import { FamilyScreen } from './screens/FamilyScreen';
import { MODULE_ICONS, ModuleScreen, MoreScreen } from './screens/MoreScreens';
import { NotificationsScreen } from './screens/NotificationsScreen';
import { OverviewScreen } from './screens/OverviewScreen';
import { ReminderCreateScreen } from './screens/ReminderCreateScreen';
import { ReminderDetailScreen } from './screens/ReminderDetailScreen';
import { ReminderEditScreen } from './screens/ReminderEditScreen';
import { ReminderShareScreen } from './screens/ReminderShareScreen';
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
export type MoreStackParams = {
  MoreList: undefined;
  Module: { id: AppModuleId };
  CalendarHome: undefined;
  Notifications: undefined;
  ReminderCreate: undefined;
  ReminderDetail: { reminderId: string };
  ReminderEdit: { reminderId: string };
  ReminderShare: { reminderId: string };
};
export type TabParams = {
  Overview: undefined;
  Documents: NavigatorScreenParams<DocumentsStackParams> | undefined;
  Family: undefined;
  More: NavigatorScreenParams<MoreStackParams> | undefined;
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
        {({ navigation }) => (
          <MoreScreen
            onOpen={(id) => {
              if (id === 'calendar') navigation.navigate('CalendarHome');
              else if (id === 'notifications') navigation.navigate('Notifications');
              else navigation.navigate('Module', { id });
            }}
          />
        )}
      </MoreStack.Screen>
      <MoreStack.Screen
        name="CalendarHome"
        component={CalendarHomeScreen}
        options={{ headerShown: false }}
      />
      <MoreStack.Screen
        name="Notifications"
        component={NotificationsScreen}
        options={{ headerShown: false }}
      />
      <MoreStack.Screen
        name="ReminderCreate"
        component={ReminderCreateScreen}
        options={{ title: 'Add reminder' }}
      />
      <MoreStack.Screen
        name="ReminderDetail"
        component={ReminderDetailScreen}
        options={{ title: 'Reminder' }}
      />
      <MoreStack.Screen
        name="ReminderEdit"
        component={ReminderEditScreen}
        options={{ title: 'Edit reminder' }}
      />
      <MoreStack.Screen
        name="ReminderShare"
        component={ReminderShareScreen}
        options={{ title: 'Sharing' }}
      />
      <MoreStack.Screen
        name="Module"
        options={({ route }) => ({
          title: APP_MODULES.find((m) => m.id === route.params.id)?.label ?? '',
        })}
      >
        {({ route }) =>
          route.params.id === 'investments' ? (
            <InvestmentsScreen />
          ) : (
            <ModuleScreen id={route.params.id} />
          )
        }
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
        <Tabs.Screen
          name="More"
          component={MoreNavigator}
          listeners={({ navigation }) => ({
            tabPress: (event) => {
              event.preventDefault();
              navigation.navigate('More', { screen: 'MoreList' });
            },
          })}
        />
        <Tabs.Screen name="Settings" component={SettingsScreen} />
      </Tabs.Navigator>
    </NavigationContainer>
  );
}
