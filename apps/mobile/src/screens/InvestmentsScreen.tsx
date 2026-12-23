import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  Alert,
  AppState,
  FlatList,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  availableOperations,
  equityFields,
  equityFailure,
  loadEquity,
  operations,
  submitEquity,
  type EquityView,
  type Inputs,
  type Operation,
} from '@pokkisham/api-client';
import { supabase } from '../supabase';
import { Card, ScreenTitle, styles } from '../components';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';

export function InvestmentsScreen() {
  const { activeFamily, account } = useWorkspace();
  return activeFamily && account ? (
    <Portfolio key={account.userId + activeFamily.familyId} family={activeFamily.familyId} />
  ) : (
    <Card title="Sign in and select a family to view investments." />
  );
}

function Choice({
  label,
  action,
  selected = false,
  busy,
}: {
  label: string;
  action: () => void;
  selected?: boolean;
  busy: boolean;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: busy }}
      disabled={busy}
      onPress={action}
      style={{
        borderRadius: 10,
        padding: 12,
        backgroundColor: selected ? c.primarySoft : c.surfaceMuted,
      }}
    >
      <Text style={{ color: selected ? c.primary : c.text, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

function Portfolio({ family }: { family: string }) {
  const { c } = useTheme();
  const [view, show] = useState<EquityView | null>(null);
  const [account, choose] = useState('');
  const [operation, pick] = useState<Operation | null>(null);
  const [values, fill] = useState<Inputs>({});
  // Native presses can arrive before React commits the preceding selection.
  // Update the draft synchronously, then freeze that exact object for review.
  const draft = useRef<Inputs>({});
  function change(key: string, value: string, toggle = false) {
    draft.current = {
      ...draft.current,
      [key]: toggle && draft.current[key] === value ? '' : value,
    };
    fill(draft.current);
  }
  const [message, say] = useState('');
  const [busy, wait] = useState(false);
  const [query, filter] = useState('');
  const token = useRef(0);
  const reset = useCallback(() => {
    pick(null);
    draft.current = {};
    fill(draft.current);
    filter('');
  }, []);
  const reload = useCallback(async () => {
    const version = ++token.current;
    show(null);
    reset();
    say('Loading…');
    if (!supabase) return;
    try {
      const result = await loadEquity(supabase, family, account);
      if (version === token.current) {
        show(result);
        say('');
        return true;
      }
    } catch {
      if (version === token.current)
        say('Unable to load investments. Check your session and try again.');
    }
  }, [account, family, reset]);
  useFocusEffect(
    useCallback(() => {
      void reload();
      const listener = AppState.addEventListener('change', (status) => {
        if (status === 'active') void reload();
        else {
          token.current++;
          show(null);
          reset();
        }
      });
      return () => {
        listener.remove();
        token.current++;
        show(null);
        reset();
      };
    }, [reload, reset]),
  );
  const d = view?.detail;
  function metrics(rows: Record<string, string>) {
    return Object.entries(rows).map(([label, value]) => (
      <View
        key={label}
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          gap: 8,
          paddingVertical: 5,
        }}
      >
        <Text style={{ color: c.textMuted }}>{label}</Text>
        <Text style={{ flexShrink: 1, color: c.text, fontWeight: '600' }}>{value}</Text>
      </View>
    ));
  }
  const input = {
    color: c.text,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    padding: 12,
  };
  const saving = useRef(false);
  async function save(reviewed: Inputs, version: number) {
    if (version !== token.current || reviewed !== draft.current) return;
    if (!view || !operation || busy || saving.current || !supabase) return;
    saving.current = true;
    wait(true);
    try {
      await submitEquity(supabase, view, operation, reviewed);
      if (version !== token.current) return;
      const refreshed = await reload();
      if (token.current === version + 1)
        Alert.alert('Saved', refreshed ? undefined : 'Refresh to see the committed change.');
    } catch (error) {
      if (version === token.current) {
        const failure = equityFailure(error);
        if (failure.uncertain) await reload();
        Alert.alert(failure.uncertain ? 'Check save status' : 'Unable to save', failure.message);
      }
    } finally {
      saving.current = false;
      wait(false);
    }
  }
  const fields = useMemo(
    () => (view && operation ? equityFields(view, operation) : []),
    [view, operation],
  );
  const rows = useMemo(() => {
    type Detail = NonNullable<EquityView['detail']>;
    type Row = { key: string } & (
      | { holding: Detail['holdings'][number] }
      | { lot: string }
      | { transaction: Detail['transactions'][number] }
      | { heading: string }
    );
    const items: Row[] = [];
    if (d) {
      for (const h of d.holdings) {
        items.push({ key: h.id, holding: h });
        h.lots.forEach((lot, i) => items.push({ key: h.id + '-' + i, lot }));
      }
      items.push({ key: 'activity', heading: 'Transactions & dividends' });
      for (const t of d.transactions) items.push({ key: t.id, transaction: t });
    }
    return items;
  }, [d]);
  return (
    <FlatList
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.screen}
      data={rows}
      initialNumToRender={8}
      windowSize={5}
      renderItem={({ item }) => {
        if ('lot' in item) return <Text style={{ color: c.text }}>FIFO · {item.lot}</Text>;
        if ('heading' in item) return <ScreenTitle title={item.heading} />;
        if ('transaction' in item) {
          const t = item.transaction;
          return <Card title={t.title} subtitle={t.description + ' · ' + t.id.slice(0, 8)} />;
        }
        const h = item.holding;
        return (
          <Card title={h.label} subtitle={h.quantity + ' units · ' + h.quote}>
            {metrics(h.values)}
            <Text style={{ color: c.textMuted }}>Beneficial owners · {h.owners}</Text>
          </Card>
        );
      }}
      ListHeaderComponent={
        <View style={{ gap: 12 }}>
          <ScreenTitle
            title="Indian equities & ETFs"
            subtitle="Visible INR demat accounts · Synthetic data · Excludes family net worth"
          />
          {message && <Text style={{ color: c.text }}>{message}</Text>}
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void reload()}>
            <Text style={{ color: c.primary, padding: 10 }}>Refresh</Text>
          </Pressable>
          {view && (
            <>
              <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
                {view.accounts.map((a) => (
                  <Choice
                    key={a.id}
                    label={a.name}
                    busy={busy}
                    action={() => {
                      if (a.id !== account) {
                        show(null);
                        choose(a.id);
                      }
                    }}
                    selected={a.id === d?.account.id}
                  />
                ))}
              </ScrollView>
              {d && (
                <Card
                  title={d.account.name + ' · ' + d.account.privacy}
                  subtitle={'Manager ' + d.manager + ' · Legal owners ' + d.owners}
                >
                  {metrics(d.metrics)}
                  <Text style={{ color: c.textMuted }}>
                    Cash includes net receipts. Charges are included in cost or proceeds.
                  </Text>
                </Card>
              )}
              <Card title="Manage investments">
                <ScrollView horizontal contentContainerStyle={{ gap: 6 }}>
                  {availableOperations(view).map((op) => (
                    <Choice
                      key={op}
                      label={operations[op]}
                      busy={busy}
                      action={() => {
                        reset();
                        pick(op);
                      }}
                      selected={op === operation}
                    />
                  ))}
                </ScrollView>
                {operation && (
                  <View style={{ gap: 12, paddingTop: 14 }}>
                    {fields.map((field) => (
                      <View key={field.key} style={{ gap: 5 }}>
                        <Text style={{ color: c.text }}>
                          {field.label}
                          {field.optional ? '' : ' *'}
                        </Text>
                        {field.key === 'instrument' && (
                          <TextInput
                            style={input}
                            placeholderTextColor={c.textMuted}
                            placeholder="Search symbol, name or ISIN"
                            value={query}
                            onChangeText={filter}
                          />
                        )}
                        {field.options &&
                        field.options.length > 30 &&
                        (field.key === 'correct' || field.key === 'out') ? (
                          <FlatList
                            horizontal
                            data={field.options}
                            keyExtractor={(item) => item.id}
                            initialNumToRender={5}
                            windowSize={3}
                            extraData={values[field.key]}
                            renderItem={({ item }) => (
                              <Choice
                                label={item.label}
                                busy={busy}
                                selected={values[field.key] === item.id}
                                action={() => change(field.key, item.id, true)}
                              />
                            )}
                          />
                        ) : field.options ? (
                          <View style={{ gap: 6 }}>
                            {field.options
                              .filter(
                                (x) =>
                                  field.key !== 'instrument' ||
                                  x.label.toLowerCase().includes(query.toLowerCase()) ||
                                  values[field.key] === x.id,
                              )
                              .map((x) => (
                                <Choice
                                  key={x.id}
                                  label={x.label}
                                  busy={busy}
                                  action={() => change(field.key, x.id, true)}
                                  selected={values[field.key] === x.id}
                                />
                              ))}
                            {!field.options.length && (
                              <Text style={{ color: c.textMuted }}>No available choices</Text>
                            )}
                          </View>
                        ) : (
                          <TextInput
                            style={input}
                            accessibilityLabel={field.label}
                            autoCorrect={false}
                            autoCapitalize="none"
                            value={values[field.key] ?? ''}
                            onChangeText={(text) => change(field.key, text)}
                          />
                        )}
                      </View>
                    ))}
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => {
                        const reviewed = draft.current;
                        const version = token.current;
                        Alert.alert(
                          operations[operation],
                          (d?.account.name ?? '') +
                            ' · Family prices and listings are shared. Corrections replace the full event. Confirm all trade charges are known and blank charges are zero.',
                          [
                            { text: 'Cancel', style: 'cancel' },
                            { text: 'Confirm', onPress: () => void save(reviewed, version) },
                          ],
                        );
                      }}
                    >
                      <Text style={{ color: c.primary, padding: 12, fontWeight: '600' }}>
                        Review and save
                      </Text>
                    </Pressable>
                    <Choice label="Close" busy={busy} action={reset} />
                  </View>
                )}
              </Card>
              {d && (
                <>
                  <ScreenTitle
                    title="Holdings"
                    subtitle="Remaining cost uses weighted average. Lots retain FIFO lineage."
                  />
                  {!d.holdings.length && (
                    <Text style={{ color: c.text }}>
                      Add an opening position or fund the account before purchasing.
                    </Text>
                  )}
                </>
              )}
            </>
          )}
        </View>
      }
      ListFooterComponent={
        view ? (
          <Card title="Family listing history">
            {view.history.map((h) => (
              <Text key={h.id} style={{ color: c.text }}>
                {h.isin} · {h.nse} {h.bse} · {h.valid_from} — {h.valid_to ?? 'current'}
              </Text>
            ))}
          </Card>
        ) : undefined
      }
    />
  );
}
