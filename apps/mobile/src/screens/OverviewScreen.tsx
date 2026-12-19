import { useMemo } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  D,
  MONTH_SHORT_NAMES,
  buildFamilyOverview,
  daysBetween,
  dec,
  formatDate,
  formatMoney,
  formatPercent,
  todayIn,
  type FamilyOverview,
} from '@pokkisham/business-logic';
import { createDemoDataset } from '@pokkisham/demo-data';
import { REMINDER_KIND_LABELS } from '@pokkisham/shared-types';
import {
  Avatar,
  Badge,
  Card,
  DemoBanner,
  LogoHeader,
  ScreenTitle,
  Stat,
  styles,
} from '../components';
import { useTheme } from '../theme';
import { useWorkspace } from '../workspace';

const compact = { compact: true } as const;

export function OverviewScreen() {
  const { c } = useTheme();
  const { account } = useWorkspace();
  const { snapshot, data } = useMemo(() => {
    const today = todayIn();
    const snapshot = createDemoDataset(today);
    return { snapshot, data: buildFamilyOverview(snapshot, today) };
  }, []);

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: c.background }}
      edges={['top', 'left', 'right']}
    >
      <ScrollView contentContainerStyle={styles.screen}>
        <LogoHeader />
        <ScreenTitle
          title="Family overview"
          subtitle={`Values as of ${formatDate(data.fx.asOf)} · USD converted at ₹${data.fx.rates.USD}`}
        />
        {snapshot.isDemo && <DemoBanner notice={snapshot.notice} />}

        <Kpis data={data} />
        <AllocationCard data={data} />
        <FamilyBreakdownCard data={data} />
        <InsuranceCard data={data} />
        <RemindersCard data={data} />
        <ActivityCard data={data} />

        {!account && (
          <Text style={{ color: c.textSubtle, fontSize: 11, textAlign: 'center', marginTop: 4 }}>
            Supabase is not configured, so sign-in is unavailable. Showing sample data only.
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Kpis({ data }: { data: FamilyOverview }) {
  const { netWorth, investments } = data;
  const gain = !dec(investments.absoluteReturn.amount).isNegative();
  return (
    <>
      <Stat
        label="Family net worth"
        emphasis
        value={formatMoney(netWorth.netWorth, compact)}
        footnote={`${formatMoney(netWorth.totalAssets, compact)} assets − ${formatMoney(netWorth.totalLiabilities, compact)} liabilities`}
      />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Stat
          label="Investment value"
          value={formatMoney(investments.currentValue, compact)}
          footnote={`${investments.holdingCount} holdings`}
        />
        <Stat
          label="Invested amount"
          value={formatMoney(investments.investedAmount, compact)}
          footnote="Net cost of current holdings"
        />
      </View>
      <Stat
        label="Overall returns"
        tone={gain ? 'positive' : 'negative'}
        value={`${formatMoney(investments.absoluteReturn, { ...compact, signDisplay: 'always' })}${
          investments.absoluteReturnPercent
            ? `  ${gain ? '↗' : '↘'} ${formatPercent(investments.absoluteReturnPercent, { decimals: 1 })}`
            : ''
        }`}
        footnote="Absolute return on cost · not annualised"
      />
    </>
  );
}

function AllocationCard({ data }: { data: FamilyOverview }) {
  const { c, chart } = useTheme();
  return (
    <Card title="Asset allocation" subtitle="All family assets by current value">
      <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden' }}>
        {data.allocation.map((s, i) => (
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
        {data.allocation.map((s, i) => (
          <View key={s.assetClass} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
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
  );
}

function FamilyBreakdownCard({ data }: { data: FamilyOverview }) {
  const { c } = useTheme();
  return (
    <Card
      title="Family breakdown"
      subtitle="Net worth by legal owner"
      footer="Jointly owned assets and loans are split by each owner’s legal share."
    >
      <View style={{ gap: 16 }}>
        {data.members.map((member) => {
          const share = member.shareOfFamilyPercent;
          const width = share ? Number(D.max(0, D.min(100, dec(share))).toFixed(2)) : 0;
          const negative = dec(member.netWorth.amount).isNegative();
          return (
            <View key={member.memberId}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Avatar name={member.displayName} />
                <View style={{ flex: 1 }}>
                  <Text
                    style={{ color: c.text, fontSize: 14, fontWeight: '500' }}
                    numberOfLines={1}
                  >
                    {member.displayName}
                  </Text>
                  <Text style={{ color: c.textMuted, fontSize: 12 }}>{member.relationship}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text
                    style={{
                      color: negative ? c.negative : c.text,
                      fontSize: 14,
                      fontWeight: '600',
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {formatMoney(member.netWorth, compact)}
                  </Text>
                  <Text style={{ color: c.textMuted, fontSize: 12, fontVariant: ['tabular-nums'] }}>
                    {share ? `${formatPercent(share, { decimals: 1 })} of family` : '—'}
                  </Text>
                </View>
              </View>
              <View
                style={{
                  marginTop: 8,
                  marginLeft: 48,
                  height: 6,
                  borderRadius: 3,
                  overflow: 'hidden',
                  backgroundColor: c.surfaceMuted,
                }}
              >
                <View
                  style={{
                    width: `${width}%`,
                    height: '100%',
                    borderRadius: 3,
                    backgroundColor: c.primary,
                  }}
                />
              </View>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

function InsuranceCard({ data }: { data: FamilyOverview }) {
  const { c } = useTheme();
  const { coverage } = data;
  const cell = { fontSize: 13, fontVariant: ['tabular-nums' as const] };
  return (
    <Card
      title="Insurance coverage"
      subtitle={`${coverage.policyCount} active policies`}
      action={<Badge label="Not counted in net worth" />}
      footer={
        <View style={{ gap: 4 }}>
          <Text style={{ color: c.textMuted, fontSize: 12 }}>
            Total premiums{' '}
            <Text style={{ color: c.text, fontWeight: '500' }}>
              {formatMoney(coverage.totalAnnualPremium)}
            </Text>{' '}
            / yr
          </Text>
          {coverage.nextRenewal && (
            <Text style={{ color: c.textMuted, fontSize: 12 }}>
              Next renewal {formatDate(coverage.nextRenewal.date)} · in{' '}
              {coverage.nextRenewal.daysUntil} days
            </Text>
          )}
        </View>
      }
    >
      <View style={{ flexDirection: 'row', paddingBottom: 8 }}>
        <Text style={{ flex: 1, color: c.textMuted, fontSize: 12, fontWeight: '500' }}>Type</Text>
        <Text style={{ width: 80, textAlign: 'right', color: c.textMuted, fontSize: 12 }}>
          Cover
        </Text>
        <Text style={{ width: 90, textAlign: 'right', color: c.textMuted, fontSize: 12 }}>
          Premium / yr
        </Text>
      </View>
      {coverage.byType.map((row) => (
        <View
          key={row.policyType}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingVertical: 9,
            borderTopWidth: 1,
            borderTopColor: c.border,
          }}
        >
          <Text style={{ flex: 1, color: c.text, fontSize: 13 }}>
            {row.label}
            {row.policyCount > 1 && (
              <Text style={{ color: c.textSubtle, fontSize: 12 }}> ×{row.policyCount}</Text>
            )}
          </Text>
          <Text style={[cell, { width: 80, textAlign: 'right', color: c.text, fontWeight: '500' }]}>
            {formatMoney(row.sumAssured, compact)}
          </Text>
          <Text style={[cell, { width: 90, textAlign: 'right', color: c.textMuted }]}>
            {formatMoney(row.annualPremium, compact)}
          </Text>
        </View>
      ))}
    </Card>
  );
}

function ReminderStatus({ status, days }: { status: string; days: number }) {
  if (status === 'overdue') {
    return <Badge label={`Overdue ${Math.abs(days)}d · unconfirmed`} tone="negative" />;
  }
  if (status === 'due_today') return <Badge label="Due today" tone="warning" />;
  return <Badge label={`In ${days} days`} tone={days <= 7 ? 'accent' : 'neutral'} />;
}

function RemindersCard({ data }: { data: FamilyOverview }) {
  const { c } = useTheme();
  return (
    <Card
      title="Upcoming reminders"
      subtitle="Overdue and next 45 days"
      footer="Reminders are only marked done when a family member confirms them."
    >
      {data.reminders.length === 0 ? (
        <Text style={{ color: c.textMuted, fontSize: 13 }}>Nothing due in the next 45 days.</Text>
      ) : (
        <View style={{ gap: 14 }}>
          {data.reminders.map((r) => {
            const [, month = '1', day = '1'] = r.dueDate.split('-');
            return (
              <View key={r.id} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                <View
                  style={{
                    width: 40,
                    alignItems: 'center',
                    borderWidth: 1,
                    borderColor: c.border,
                    borderRadius: 6,
                    paddingVertical: 4,
                  }}
                >
                  <Text
                    style={{
                      color: c.textMuted,
                      fontSize: 10,
                      fontWeight: '500',
                      textTransform: 'uppercase',
                    }}
                  >
                    {MONTH_SHORT_NAMES[Number(month) - 1]}
                  </Text>
                  <Text
                    style={{
                      color: c.text,
                      fontSize: 14,
                      fontWeight: '600',
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {Number(day)}
                  </Text>
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <Text style={{ color: c.text, fontSize: 14, fontWeight: '500' }}>
                      {r.title}
                    </Text>
                    <ReminderStatus status={r.status} days={r.daysUntilDue} />
                  </View>
                  <Text style={{ color: c.textMuted, fontSize: 12 }}>
                    {[
                      REMINDER_KIND_LABELS[r.kind],
                      r.ownerName,
                      r.amount && formatMoney(r.amount, { decimals: 0 }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </Card>
  );
}

function when(occurredAt: string, today: string): string {
  const date = occurredAt.slice(0, 10);
  const time = occurredAt.slice(11, 16);
  const ago = daysBetween(date, today);
  if (ago === 0) return `Today, ${time}`;
  if (ago === 1) return `Yesterday, ${time}`;
  if (ago < 7) return `${ago} days ago`;
  return formatDate(date);
}

function ActivityCard({ data }: { data: FamilyOverview }) {
  const { c } = useTheme();
  return (
    <Card title="Recent activity" subtitle="Changes across the family workspace">
      <View style={{ gap: 16 }}>
        {data.activity.map((item) => (
          <View key={item.id} style={{ flexDirection: 'row', gap: 12 }}>
            <Avatar name={item.actorName} size={28} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontSize: 14 }}>{item.summary}</Text>
              <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 2 }}>
                {item.actorName} · {when(item.occurredAt, data.today)}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}
