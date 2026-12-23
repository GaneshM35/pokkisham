import { Pressable, ScrollView, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { APP_MODULES, type AppModuleId } from '@pokkisham/shared-types';
import { Badge, Card, Message, styles } from '../components';
import { useTheme } from '../theme';

type IconName = keyof typeof Ionicons.glyphMap;

/** Modules without a tab of their own. Documents has its own tab. */
export const MORE_MODULES = APP_MODULES.filter(
  (m) => !['overview', 'documents', 'family', 'settings'].includes(m.id),
);

export const MODULE_ICONS: Record<AppModuleId, IconName> = {
  overview: 'home-outline',
  investments: 'trending-up-outline',
  insurance: 'shield-checkmark-outline',
  documents: 'document-lock-outline',
  calendar: 'calendar-outline',
  family: 'people-outline',
  reports: 'bar-chart-outline',
  settings: 'settings-outline',
};

export function MoreScreen({ onOpen }: { onOpen: (id: AppModuleId | 'notifications') => void }) {
  const { c } = useTheme();
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <View
        style={[styles.card, { backgroundColor: c.surface, borderColor: c.border, padding: 0 }]}
      >
        <Pressable
          onPress={() => onOpen('notifications')}
          accessibilityRole="button"
          accessibilityLabel="Notifications"
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingHorizontal: 16,
            paddingVertical: 14,
            backgroundColor: pressed ? c.surfaceMuted : 'transparent',
          })}
        >
          <Ionicons name="notifications-outline" size={20} color={c.primary} />
          <Text style={{ flex: 1, color: c.text, fontSize: 15 }}>Notifications</Text>
          <Text style={{ color: c.textSubtle, fontSize: 12 }}>Open</Text>
          <Ionicons name="chevron-forward" size={16} color={c.textSubtle} />
        </Pressable>
        {MORE_MODULES.map((m) => (
          <Pressable
            key={m.id}
            onPress={() => onOpen(m.id)}
            accessibilityRole="button"
            accessibilityLabel={
              m.id === 'calendar' || m.id === 'investments'
                ? m.label
                : `${m.label}, coming in milestone ${m.milestone}`
            }
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingHorizontal: 16,
              paddingVertical: 14,
              borderTopWidth: 1,
              borderTopColor: c.border,
              backgroundColor: pressed ? c.surfaceMuted : 'transparent',
            })}
          >
            <Ionicons name={MODULE_ICONS[m.id]} size={20} color={c.primary} />
            <Text style={{ flex: 1, color: c.text, fontSize: 15 }}>{m.label}</Text>
            <Text style={{ color: c.textSubtle, fontSize: 12 }}>
              {m.id === 'calendar' || m.id === 'investments' ? 'Open' : `Milestone ${m.milestone}`}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={c.textSubtle} />
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

export function ModuleScreen({ id }: { id: AppModuleId }) {
  const { c } = useTheme();
  const module = APP_MODULES.find((m) => m.id === id);
  if (!module) return null;
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Card>
        <View style={{ gap: 12, alignItems: 'flex-start' }}>
          <Ionicons name={MODULE_ICONS[module.id]} size={28} color={c.primary} />
          <Badge label={`Coming in Milestone ${module.milestone}`} tone="primary" />
          <Message>{module.description}</Message>
        </View>
      </Card>
    </ScrollView>
  );
}
