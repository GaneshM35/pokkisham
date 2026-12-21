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
import { formatDate } from '@pokkisham/business-logic';
import { DOCUMENT_CATEGORIES, type DocumentListFilters } from '@pokkisham/validation';
import { Badge, Card, FamilySwitcher, Message, ScreenTitle, Stat, styles } from '../components';
import {
  EMPTY_DOCUMENT_FILTERS,
  loadVaultContext,
  loadVisibleDocuments,
  type DocumentListItem,
} from '../document-data';
import { summarizeDocuments } from '../document-summary';
import { DOCUMENT_CATEGORY_LABELS, privacyLabel, privacyTone } from '../document-labels';
import { PickerField } from '../forms';
import { useLoader } from '../family-data';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';
import type { DocumentsStackParams } from '../navigation';

async function loadHome(key: string) {
  const [familyId, userId] = key.split(':');
  if (!familyId || !userId) throw new Error('Could not load documents');
  const context = await loadVaultContext(familyId, userId);
  const documents = await loadVisibleDocuments(familyId, EMPTY_DOCUMENT_FILTERS);
  return { context, documents };
}

async function loadFilteredDocuments(key: string) {
  const separator = key.indexOf(':{');
  const familyId = key.split(':')[0];
  if (!familyId || separator < 0) throw new Error('Could not load documents');
  const filters = JSON.parse(key.slice(separator + 1)) as DocumentListFilters;
  return loadVisibleDocuments(familyId, filters);
}

export function DocumentsHomeScreen() {
  const { c } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<DocumentsStackParams>>();
  const { account, activeFamily, setActiveFamilyId } = useWorkspace();
  const [filters, setFilters] = useState<DocumentListFilters>(EMPTY_DOCUMENT_FILTERS);
  const homeKey = account && activeFamily ? `${activeFamily.familyId}:${account.userId}` : null;
  const home = useLoader(homeKey, loadHome);
  const listKey = homeKey ? `${homeKey}:${JSON.stringify(filters)}` : null;
  const list = useLoader(listKey, loadFilteredDocuments);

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
    return summarizeDocuments(home.state.data.documents);
  }, [home.state]);

  const canCreate =
    home.state.status === 'ready' && home.state.data.context.permissions.includes('create');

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
          title="Documents"
          subtitle="Private family records you are allowed to see. Counts never include hidden documents."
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
            <Message>Sign in to open the family document vault.</Message>
          </Card>
        ) : home.state.status === 'loading' ? (
          <ActivityIndicator />
        ) : home.state.status === 'error' ? (
          <Card>
            <Message>Could not load documents. Pull to try again.</Message>
          </Card>
        ) : (
          <>
            {canCreate && (
              <Pressable
                onPress={() => navigation.navigate('DocumentCreate')}
                accessibilityRole="button"
                accessibilityLabel="Add document"
                style={{
                  alignSelf: 'flex-start',
                  backgroundColor: c.primary,
                  borderRadius: 8,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                }}
              >
                <Text style={{ color: c.primaryForeground, fontWeight: '600' }}>Add document</Text>
              </Pressable>
            )}
            {summary && <Dashboard summary={summary} />}
            <Filters filters={filters} onChange={setFilters} />
            <DocumentList
              state={list.state}
              onOpen={(id) => navigation.navigate('DocumentDetail', { documentId: id })}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Dashboard({ summary }: { summary: ReturnType<typeof summarizeDocuments> }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Stat label="Total" value={String(summary.total)} footnote="Visible documents" emphasis />
        <Stat label="Expiring" value={String(summary.expiring.length)} footnote="Next 30 days" />
      </View>
      <Stat
        label="Missing file"
        value={String(summary.missingFile)}
        footnote="Visible documents without a verified file"
      />
      <Card title="By category" subtitle="Visible documents only.">
        {summary.byCategory.length === 0 ? (
          <Message>No documents yet.</Message>
        ) : (
          summary.byCategory.map(([category, count]) => (
            <View
              key={category}
              style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}
            >
              <Text style={{ color: c.text }}>
                {DOCUMENT_CATEGORY_LABELS[category as keyof typeof DOCUMENT_CATEGORY_LABELS]}
              </Text>
              <Text style={{ color: c.textMuted }}>{count}</Text>
            </View>
          ))
        )}
      </Card>
      <Card title="Recently added">
        <DocLinks items={summary.recent} empty="Nothing added yet." />
      </Card>
      <Card
        title="Expiring or renewing"
        subtitle="Uses document expiry and renewal dates, not version dates."
      >
        <DocLinks
          items={summary.expiring}
          empty="No documents expire in the next 30 days."
          date={(doc) => doc.expiresOn}
        />
        <View style={{ height: 10 }} />
        <DocLinks
          items={summary.renewing}
          empty="No renewals in the next 30 days."
          date={(doc) => doc.renewalOn}
        />
      </Card>
    </View>
  );
}

function DocLinks({
  items,
  empty,
  date,
}: {
  items: DocumentListItem[];
  empty: string;
  date?: (doc: DocumentListItem) => string | null;
}) {
  const { c } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<DocumentsStackParams>>();
  if (items.length === 0) return <Message>{empty}</Message>;
  return (
    <View style={{ gap: 8 }}>
      {items.map((doc) => (
        <Pressable
          key={doc.id}
          onPress={() => navigation.navigate('DocumentDetail', { documentId: doc.id })}
          accessibilityRole="button"
          accessibilityLabel={doc.title}
        >
          <Text style={{ color: c.primary, fontSize: 14 }}>{doc.title}</Text>
          {date?.(doc) && (
            <Text style={{ color: c.textMuted, fontSize: 12 }}>{formatDate(date(doc)!)}</Text>
          )}
        </Pressable>
      ))}
    </View>
  );
}

function Filters({
  filters,
  onChange,
}: {
  filters: DocumentListFilters;
  onChange: (filters: DocumentListFilters) => void;
}) {
  const { c } = useTheme();
  return (
    <Card title="Search and filters">
      <View style={{ gap: 10 }}>
        <TextInput
          value={filters.q}
          onChangeText={(q) => onChange({ ...filters, q: q.slice(0, 120) })}
          placeholder="Search titles"
          placeholderTextColor={c.textSubtle}
          accessibilityLabel="Search titles"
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
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
        >
          {['', ...DOCUMENT_CATEGORIES].map((category) => {
            const active = filters.category === category;
            return (
              <Pressable
                key={category || 'all'}
                onPress={() => onChange({ ...filters, category })}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={{
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: active ? c.primary : c.border,
                  backgroundColor: active ? c.primarySoft : c.surface,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                }}
              >
                <Text style={{ color: active ? c.primary : c.text, fontSize: 13 }}>
                  {category
                    ? DOCUMENT_CATEGORY_LABELS[category as keyof typeof DOCUMENT_CATEGORY_LABELS]
                    : 'All'}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <PickerField
          label="Sort"
          value={filters.sort}
          options={[
            { value: 'newest', label: 'Newest' },
            { value: 'title', label: 'Title' },
            { value: 'category', label: 'Category' },
            { value: 'expiry', label: 'Expiry' },
          ]}
          onChange={(sort) => onChange({ ...filters, sort: sort as DocumentListFilters['sort'] })}
        />
      </View>
    </Card>
  );
}

function DocumentList({
  state,
  onOpen,
}: {
  state: ReturnType<typeof useLoader<DocumentListItem[]>>['state'];
  onOpen: (id: string) => void;
}) {
  const { c } = useTheme();
  if (state.status === 'loading') return <ActivityIndicator />;
  if (state.status === 'error') {
    return (
      <Card>
        <Message>Could not load the document list. Pull to try again.</Message>
      </Card>
    );
  }
  if (state.data.length === 0) {
    return (
      <Card>
        <Message>No documents match these filters.</Message>
      </Card>
    );
  }
  return (
    <View style={{ gap: 10 }}>
      {state.data.map((doc) => (
        <Pressable
          key={doc.id}
          onPress={() => onOpen(doc.id)}
          accessibilityRole="button"
          accessibilityLabel={`${doc.title}, ${privacyLabel(doc.privacy)}`}
        >
          <Card>
            <View style={{ gap: 6 }}>
              <Text style={{ color: c.text, fontSize: 16, fontWeight: '600' }}>{doc.title}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <Badge label={DOCUMENT_CATEGORY_LABELS[doc.category]} />
                <Badge label={privacyLabel(doc.privacy)} tone={privacyTone(doc.privacy)} />
                {!doc.currentVersionId && <Badge label="Missing file" tone="warning" />}
              </View>
              {doc.expiresOn && (
                <Text style={{ color: c.textMuted, fontSize: 12 }}>
                  Expires {formatDate(doc.expiresOn)}
                </Text>
              )}
            </View>
          </Card>
        </Pressable>
      ))}
    </View>
  );
}
