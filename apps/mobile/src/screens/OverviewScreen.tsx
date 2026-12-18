import { useMemo } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  buildFamilyOverview,
  dec,
  formatDate,
  formatMoney,
  formatPercent,
  todayIn,
} from '@pokkisham/business-logic';
import { createDemoDataset } from '@pokkisham/demo-data';
import { APP_MODULES } from '@pokkisham/shared-types';
import { Card, DemoBanner, LogoHeader, Stat } from '../components';
import type { MobileFamily } from '../session';
import { useTheme } from '../theme';

const compact = { compact: true } as const;

export interface Account {
  email: string;
  families: MobileFamily[] | null;
  onSignOut: () => void;
}

/** `account` is null when Supabase is not configured (sample data only). */
export function OverviewScreen({ account }: { account: Account | null }) {
  const { c, chart } = useTheme();
  const { snapshot, data } = useMemo(() => {
    const today = todayIn();
    const snapshot = createDemoDataset(today);
    return { snapshot, data: buildFamilyOverview(snapshot, today) };
  }, []);

  const { netWorth, investments, allocation, coverage } = data;
  const gain = !dec(investments.absoluteReturn.amount).isNegative();
  const upcoming = APP_MODULES.filter((m) => m.milestone > 2);

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: c.background }}
      edges={['top', 'left', 'right']}
    >
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
        <LogoHeader />

        <View style={{ marginTop: 8 }}>
          <Text style={{ color: c.text, fontSize: 24, fontWeight: '600' }}>Family overview</Text>
          <Text style={{ color: c.textMuted, fontSize: 13, marginTop: 2 }}>
            {data.familyName} · values as of {formatDate(data.fx.asOf)}
          </Text>
        </View>

        {snapshot.isDemo && <DemoBanner notice={snapshot.notice} />}

        <Stat
          label="Family net worth"
          value={formatMoney(netWorth.netWorth, compact)}
          footnote={`${formatMoney(netWorth.totalAssets, compact)} assets − ${formatMoney(netWorth.totalLiabilities, compact)} liabilities`}
        />
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Stat
            label="Investments"
            value={formatMoney(investments.currentValue, compact)}
            footnote={`${investments.holdingCount} holdings`}
          />
          <Stat
            label="Invested"
            value={formatMoney(investments.investedAmount, compact)}
            footnote="Net cost"
          />
        </View>
        <Stat
          label="Overall returns"
          tone={gain ? 'positive' : 'negative'}
          value={`${formatMoney(investments.absoluteReturn, { ...compact, signDisplay: 'always' })}${
            investments.absoluteReturnPercent
              ? `  ${formatPercent(investments.absoluteReturnPercent, { decimals: 1, signDisplay: 'always' })}`
              : ''
          }`}
          footnote="Absolute return on cost · not annualised"
        />

        <Card title="Asset allocation" subtitle="All family assets by current value">
          <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden' }}>
            {allocation.map((s, i) => (
              <View
                key={s.assetClass}
                style={{
                  flex: Number(dec(s.percent).toFixed(4)),
                  backgroundColor: chart[i % chart.length],
                }}
              />
            ))}
          </View>
          <View style={{ marginTop: 12, gap: 8 }}>
            {allocation.map((s, i) => (
              <View
                key={s.assetClass}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
              >
                <View
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: 5,
                    backgroundColor: chart[i % chart.length],
                  }}
                />
                <Text style={{ flex: 1, color: c.text, fontSize: 13 }}>{s.label}</Text>
                <Text style={{ color: c.textMuted, fontSize: 13, fontVariant: ['tabular-nums'] }}>
                  {formatPercent(s.percent, { decimals: 1 })}
                </Text>
                <Text
                  style={{
                    width: 78,
                    textAlign: 'right',
                    color: c.text,
                    fontSize: 13,
                    fontWeight: '600',
                  }}
                >
                  {formatMoney(s.value, compact)}
                </Text>
              </View>
            ))}
          </View>
        </Card>

        <Card title="Insurance coverage" subtitle="Protection — not counted in net worth">
          <View style={{ gap: 8 }}>
            {coverage.byType.map((row) => (
              <View
                key={row.policyType}
                style={{ flexDirection: 'row', justifyContent: 'space-between' }}
              >
                <Text style={{ color: c.text, fontSize: 13 }}>{row.label}</Text>
                <Text style={{ color: c.text, fontSize: 13, fontWeight: '600' }}>
                  {formatMoney(row.sumAssured, compact)}
                </Text>
              </View>
            ))}
            <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 4 }}>
              Premiums {formatMoney(coverage.totalAnnualPremium, { decimals: 0 })} / yr
            </Text>
          </View>
        </Card>

        <Card title="Upcoming reminders" subtitle="Done only when a family member confirms">
          <View style={{ gap: 10 }}>
            {data.reminders.map((r) => (
              <View key={r.id} style={{ flexDirection: 'row', gap: 10 }}>
                <Text style={{ width: 52, color: c.textMuted, fontSize: 12 }}>
                  {formatDate(r.dueDate).replace(/ \d{4}$/, '')}
                </Text>
                <Text style={{ flex: 1, color: c.text, fontSize: 13 }}>{r.title}</Text>
                <Text
                  style={{
                    fontSize: 12,
                    color: r.status === 'overdue' ? c.negative : c.textMuted,
                  }}
                >
                  {r.status === 'overdue'
                    ? 'Overdue'
                    : r.status === 'due_today'
                      ? 'Today'
                      : `${r.daysUntilDue}d`}
                </Text>
              </View>
            ))}
          </View>
        </Card>

        <Card title="Coming next">
          <View style={{ gap: 8 }}>
            {upcoming.map((m) => (
              <View key={m.id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ color: c.text, fontSize: 13 }}>{m.label}</Text>
                <Text style={{ color: c.textSubtle, fontSize: 12 }}>Milestone {m.milestone}</Text>
              </View>
            ))}
          </View>
        </Card>

        {account ? (
          <Card title="Your account" subtitle={account.email}>
            <View style={{ gap: 8 }}>
              {account.families === null ? (
                <Text style={{ color: c.textMuted, fontSize: 13 }}>Loading families…</Text>
              ) : account.families.length === 0 ? (
                <Text style={{ color: c.textMuted, fontSize: 13 }}>
                  No family workspaces yet. Create one or accept an invitation on the web app.
                </Text>
              ) : (
                account.families.map((f) => (
                  <View
                    key={f.familyId}
                    style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}
                  >
                    <Text style={{ color: c.text, fontSize: 13, flex: 1 }}>{f.familyName}</Text>
                    <Text style={{ color: c.textMuted, fontSize: 12 }}>{f.roleName}</Text>
                  </View>
                ))
              )}
              <Pressable
                onPress={account.onSignOut}
                accessibilityRole="button"
                style={{
                  marginTop: 6,
                  height: 40,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: c.border,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ color: c.text, fontSize: 14, fontWeight: '500' }}>Sign out</Text>
              </Pressable>
            </View>
          </Card>
        ) : (
          <Text style={{ color: c.textSubtle, fontSize: 11, textAlign: 'center', marginTop: 4 }}>
            Supabase is not configured, so sign-in is unavailable. Showing sample data only.
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
