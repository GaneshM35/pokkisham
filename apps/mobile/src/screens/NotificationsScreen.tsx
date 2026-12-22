import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { GENERIC_REMINDER_NOTIFICATION } from '@pokkisham/shared-types';
import { markNotificationRead } from '../actions';
import { Card, FamilySwitcher, Message, ScreenTitle, styles } from '../components';
import { useLoader } from '../family-data';
import { loadMyNotifications, type InAppNotification } from '../notification-data';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';
import type { MoreStackParams } from '../navigation';

export function NotificationsScreen() {
  const { c } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<MoreStackParams>>();
  const { account, activeFamily, setActiveFamilyId } = useWorkspace();
  const familyId = activeFamily?.familyId ?? null;
  const list = useLoader(account && familyId ? familyId : null, loadMyNotifications);
  const refresh = list.refresh;
  const loadedOnce = useRef(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!loadedOnce.current) {
        loadedOnce.current = true;
        return;
      }
      refresh();
    }, [refresh]),
  );

  async function openNotice(notice: InAppNotification) {
    setOpening(notice.id);
    setError(null);
    const marked = await markNotificationRead(notice.id);
    setOpening(null);
    if (!marked.ok) {
      setError(marked.message);
      return;
    }
    navigation.navigate('ReminderDetail', { reminderId: notice.reminderId });
  }

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: c.background }}
      edges={['top', 'left', 'right']}
    >
      <ScrollView
        contentContainerStyle={styles.screen}
        refreshControl={
          account ? (
            <RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} />
          ) : undefined
        }
      >
        <ScreenTitle
          title="Notifications"
          subtitle="Notices stay generic until you open the authorized reminder."
        />
        {account && activeFamily && account.families && (
          <FamilySwitcher
            families={account.families}
            activeId={activeFamily.familyId}
            onSelect={setActiveFamilyId}
          />
        )}
        {!account ? (
          <Card>
            <Message>Sign in to open family notifications.</Message>
          </Card>
        ) : list.state.status === 'loading' ? (
          <ActivityIndicator />
        ) : list.state.status === 'error' ? (
          <Card>
            <Message>Could not load notifications. Pull to try again.</Message>
          </Card>
        ) : (
          <Card
            title="In-app reminders"
            subtitle="Titles, amounts and document names are never shown here."
          >
            {error && <Message>{error}</Message>}
            {list.state.data.length === 0 ? (
              <Message>No reminder notices right now.</Message>
            ) : (
              <View style={{ gap: 12 }}>
                {list.state.data.map((notice) => (
                  <Pressable
                    key={notice.id}
                    onPress={() => void openNotice(notice)}
                    disabled={opening === notice.id}
                    accessibilityRole="button"
                    accessibilityLabel="Open reminder notice"
                    style={{
                      borderWidth: 1,
                      borderColor: c.border,
                      borderRadius: 8,
                      padding: 12,
                      gap: 4,
                    }}
                  >
                    <Text style={{ color: c.text, fontSize: 14 }}>
                      {GENERIC_REMINDER_NOTIFICATION}
                    </Text>
                    <Text style={{ color: c.textMuted, fontSize: 12 }}>
                      {notice.readAt ? 'Read' : 'Unread'} · due {notice.occurrenceOn}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
