import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { formatDate, todayIn } from '@pokkisham/business-logic';
import { PRIVACY_LEVELS, PRIVACY_LEVEL_LABELS, REMINDER_KINDS } from '@pokkisham/shared-types';
import type { ReminderListFilters, ReminderView } from '@pokkisham/validation';
import { Badge, Card, FamilySwitcher, Message, ScreenTitle, Stat, styles } from '../components';
import { loadVaultContext } from '../document-data';
import { privacyLabel, privacyTone } from '../document-labels';
import { useLoader } from '../family-data';
import { PickerField } from '../forms';
import { monthGrid, monthLabel, shiftMonth } from '../reminder-calendar';
import {
  EMPTY_REMINDER_FILTERS,
  loadVisibleReminders,
  summarizeReminders,
  type ReminderListItem,
} from '../reminder-data';
import { formatDueTime, reminderKindLabel } from '../reminder-labels';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';
import type { MoreStackParams } from '../navigation';
import { ReminderStatusBadge } from './ReminderBits';

const VIEWS: { value: ReminderView; label: string }[] = [
  { value: 'attention', label: 'Needs attention' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'open', label: 'All open' },
  { value: 'history', label: 'History' },
];

async function loadHome(key: string) {
  const [familyId, userId] = key.split(':');
  if (!familyId || !userId) throw new Error('Could not load reminders');
  const context = await loadVaultContext(familyId, userId);
  const listed = await loadVisibleReminders(familyId, {
    ...EMPTY_REMINDER_FILTERS,
    view: 'open',
    month: todayIn().slice(0, 7),
  });
  return { context, listed };
}

async function loadFiltered(key: string) {
  const separator = key.indexOf(':{');
  const familyId = key.split(':')[0];
  if (!familyId || separator < 0) throw new Error('Could not load reminders');
  const filters = JSON.parse(key.slice(separator + 1)) as ReminderListFilters;
  return loadVisibleReminders(familyId, filters);
}

export function CalendarHomeScreen() {
  const { c } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<MoreStackParams>>();
  const { account, activeFamily, setActiveFamilyId } = useWorkspace();
  const [filters, setFilters] = useState<ReminderListFilters>({
    ...EMPTY_REMINDER_FILTERS,
    month: todayIn().slice(0, 7),
  });
  const homeKey = account && activeFamily ? `${activeFamily.familyId}:${account.userId}` : null;
  const home = useLoader(homeKey, loadHome);
  const listKey = homeKey ? `${activeFamily?.familyId}:${JSON.stringify(filters)}` : null;
  const list = useLoader(listKey, loadFiltered);

  const refreshHome = home.refresh;
  const refreshList = list.refresh;
  useFocusEffect(
    useCallback(() => {
      refreshHome(true);
      refreshList(true);
    }, [refreshHome, refreshList]),
  );

  const summary = useMemo(() => {
    if (home.state.status !== 'ready') return null;
    return summarizeReminders(home.state.data.listed.reminders);
  }, [home.state]);

  const canCreate =
    home.state.status === 'ready' && home.state.data.context.permissions.includes('create');
  const people = home.state.status === 'ready' ? home.state.data.context.people : [];

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: c.background }}
      edges={['top', 'left', 'right']}
    >
      <ScrollView
        contentContainerStyle={styles.screen}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          account ? (
            <RefreshControl
              refreshing={home.refreshing || list.refreshing}
              onRefresh={() => {
                account.reloadFamilies();
                home.refresh();
                list.refresh();
              }}
            />
          ) : undefined
        }
      >
        <ScreenTitle
          title="Calendar"
          subtitle="Reminders you are allowed to see. Hidden records never appear here."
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
            <Message>Sign in to open family reminders.</Message>
          </Card>
        ) : home.state.status === 'loading' ? (
          <ActivityIndicator />
        ) : home.state.status === 'error' ? (
          <Card>
            <Message>Could not load reminders. Pull to try again.</Message>
          </Card>
        ) : (
          <>
            <Pressable
              onPress={() => navigation.navigate('Notifications')}
              accessibilityRole="button"
              accessibilityLabel="Notifications"
            >
              <Text style={{ color: c.primary, fontWeight: '600' }}>Notifications</Text>
            </Pressable>
            {canCreate && (
              <Pressable
                onPress={() => navigation.navigate('ReminderCreate')}
                accessibilityRole="button"
                accessibilityLabel="Add reminder"
                style={{
                  alignSelf: 'flex-start',
                  backgroundColor: c.primary,
                  borderRadius: 8,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                }}
              >
                <Text style={{ color: c.primaryForeground, fontWeight: '600' }}>Add reminder</Text>
              </Pressable>
            )}
            {summary && (
              <View style={{ gap: 12 }}>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <Stat label="Open" value={String(summary.open)} footnote="Visible reminders" />
                  <Stat
                    label="Overdue"
                    value={String(summary.overdue)}
                    footnote="Still unconfirmed"
                  />
                </View>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <Stat
                    label="Due today"
                    value={String(summary.dueToday)}
                    footnote="Confirm today"
                  />
                  <Stat label="Due soon" value={String(summary.dueSoon)} footnote="Next 7 days" />
                </View>
              </View>
            )}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['list', 'month'] as const).map((layout) => {
                const active = filters.layout === layout;
                return (
                  <Pressable
                    key={layout}
                    onPress={() =>
                      setFilters((current) => ({
                        ...current,
                        layout,
                        view: layout === 'month' ? 'open' : current.view,
                      }))
                    }
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={{
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: active ? c.primary : c.border,
                      backgroundColor: active ? c.primarySoft : c.surface,
                      paddingHorizontal: 14,
                      paddingVertical: 7,
                    }}
                  >
                    <Text
                      style={{
                        color: active ? c.primary : c.text,
                        fontSize: 13,
                        fontWeight: '500',
                      }}
                    >
                      {layout === 'list' ? 'List' : 'Month'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Filters filters={filters} people={people} onChange={setFilters} />
            {list.state.status === 'loading' ? (
              <ActivityIndicator />
            ) : list.state.status === 'error' ? (
              <Card>
                <Message>Could not load reminders. Pull to try again.</Message>
              </Card>
            ) : filters.layout === 'month' ? (
              <MonthView
                month={filters.month}
                today={list.state.data.today}
                reminders={list.state.data.reminders}
                timezone={list.state.data.settings.timezone}
                onMonth={(month) => setFilters((current) => ({ ...current, month }))}
                onOpen={(reminderId) => navigation.navigate('ReminderDetail', { reminderId })}
              />
            ) : (
              <ReminderList
                reminders={list.state.data.reminders}
                timezone={list.state.data.settings.timezone}
                onOpen={(reminderId) => navigation.navigate('ReminderDetail', { reminderId })}
              />
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Filters({
  filters,
  people,
  onChange,
}: {
  filters: ReminderListFilters;
  people: { id: string; displayName: string }[];
  onChange: (filters: ReminderListFilters) => void;
}) {
  const { c } = useTheme();
  return (
    <Card title="Search and filters">
      <View style={{ gap: 10 }}>
        <TextInput
          value={filters.q}
          onChangeText={(q) => onChange({ ...filters, q: q.slice(0, 120) })}
          placeholder="Search visible reminders"
          placeholderTextColor={c.textSubtle}
          accessibilityLabel="Search visible reminders"
          style={{
            borderWidth: 1,
            borderColor: c.border,
            backgroundColor: c.surface,
            color: c.text,
            borderRadius: 8,
            paddingHorizontal: 12,
            height: 44,
          }}
        />
        <PickerField
          label="View"
          value={filters.view}
          options={VIEWS}
          onChange={(view) => onChange({ ...filters, view: view as ReminderView })}
        />
        <PickerField
          label="Kind"
          value={filters.kind}
          options={[
            { value: '', label: 'All kinds' },
            ...REMINDER_KINDS.map((kind) => ({ value: kind, label: reminderKindLabel(kind) })),
          ]}
          onChange={(kind) => onChange({ ...filters, kind })}
        />
        <PickerField
          label="Privacy"
          value={filters.privacy}
          options={[
            { value: '', label: 'All privacy levels' },
            ...PRIVACY_LEVELS.map((privacy) => ({
              value: privacy,
              label: PRIVACY_LEVEL_LABELS[privacy],
            })),
          ]}
          onChange={(privacy) => onChange({ ...filters, privacy })}
        />
        <PickerField
          label="Owner"
          value={filters.owner}
          options={[
            { value: '', label: 'Anyone' },
            ...people.map((person) => ({ value: person.id, label: person.displayName })),
          ]}
          onChange={(owner) => onChange({ ...filters, owner })}
        />
        <PickerField
          label="Assigned to"
          value={filters.assigned}
          options={[
            { value: '', label: 'Anyone' },
            ...people.map((person) => ({ value: person.id, label: person.displayName })),
          ]}
          onChange={(assigned) => onChange({ ...filters, assigned })}
        />
      </View>
    </Card>
  );
}

export function ReminderList({
  reminders,
  timezone,
  onOpen,
  empty = 'No reminders match these filters.',
}: {
  reminders: ReminderListItem[];
  timezone: string;
  onOpen: (reminderId: string) => void;
  empty?: string;
}) {
  const { c } = useTheme();
  if (reminders.length === 0) {
    return (
      <Card>
        <Message>{empty}</Message>
      </Card>
    );
  }
  return (
    <Card
      title="Reminders"
      subtitle={`${reminders.length} visible. Due dates stay calendar dates in ${timezone}.`}
    >
      <View style={{ gap: 14 }}>
        {reminders.map((reminder) => (
          <Pressable
            key={reminder.id}
            onPress={() => onOpen(reminder.id)}
            accessibilityRole="button"
            accessibilityLabel={reminder.displayTitle}
            style={{ gap: 4 }}
          >
            <Text style={{ color: c.primary, fontSize: 15, fontWeight: '500' }}>
              {reminder.displayTitle}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <Text style={{ color: c.textMuted, fontSize: 12 }}>
                {reminderKindLabel(reminder.kind)}
              </Text>
              <Badge label={privacyLabel(reminder.privacy)} tone={privacyTone(reminder.privacy)} />
              {reminder.generated && (
                <Text style={{ color: c.textMuted, fontSize: 12 }}>From document</Text>
              )}
              <ReminderStatusBadge
                status={reminder.displayStatus}
                daysUntilDue={reminder.daysUntilDue}
              />
            </View>
            <Text style={{ color: c.textMuted, fontSize: 12 }}>
              {formatDate(reminder.dueOn)}
              {formatDueTime(reminder.dueTime) ? ` · ${formatDueTime(reminder.dueTime)}` : ''}
            </Text>
          </Pressable>
        ))}
      </View>
    </Card>
  );
}

function MonthView({
  month,
  today,
  reminders,
  timezone,
  onMonth,
  onOpen,
}: {
  month: string;
  today: string;
  reminders: ReminderListItem[];
  timezone: string;
  onMonth: (month: string) => void;
  onOpen: (reminderId: string) => void;
}) {
  const { c } = useTheme();
  const [selected, setSelected] = useState(today.startsWith(month) ? today : `${month}-01`);
  const byDate = useMemo(() => {
    const map = new Map<string, ReminderListItem[]>();
    for (const reminder of reminders) {
      const list = map.get(reminder.dueOn) ?? [];
      list.push(reminder);
      map.set(reminder.dueOn, list);
    }
    return map;
  }, [reminders]);
  const selectedItems = byDate.get(selected) ?? [];

  return (
    <View style={{ gap: 12 }}>
      <Card title={monthLabel(month)} subtitle={`Due dates stay calendar dates in ${timezone}.`}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
          <Pressable
            onPress={() => onMonth(shiftMonth(month, -1))}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
          >
            <Text style={{ color: c.primary }}>Previous</Text>
          </Pressable>
          <Pressable
            onPress={() => onMonth(shiftMonth(month, 1))}
            accessibilityRole="button"
            accessibilityLabel="Next month"
          >
            <Text style={{ color: c.primary }}>Next</Text>
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row' }}>
          {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => (
            <Text
              key={`${day}-${index}`}
              style={{ flex: 1, textAlign: 'center', color: c.textMuted, fontSize: 11 }}
            >
              {day}
            </Text>
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {monthGrid(month).map((cell) => {
            const count = byDate.get(cell.date)?.length ?? 0;
            const isSelected = cell.date === selected;
            return (
              <Pressable
                key={cell.date}
                onPress={() => setSelected(cell.date)}
                accessibilityRole="button"
                accessibilityLabel={cell.date}
                style={{
                  width: '14.28%',
                  minHeight: 44,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: cell.inMonth ? 1 : 0.4,
                  backgroundColor: isSelected ? c.primarySoft : 'transparent',
                  borderWidth: cell.date === today ? 1 : 0,
                  borderColor: c.primary,
                }}
              >
                <Text style={{ color: c.text, fontSize: 13, fontVariant: ['tabular-nums'] }}>
                  {Number(cell.date.slice(8))}
                </Text>
                {count > 0 && (
                  <Text style={{ color: c.primary, fontSize: 10, fontWeight: '600' }}>{count}</Text>
                )}
              </Pressable>
            );
          })}
        </View>
      </Card>
      <ReminderList
        reminders={selectedItems}
        timezone={timezone}
        onOpen={onOpen}
        empty="No visible reminders on this date."
      />
    </View>
  );
}
