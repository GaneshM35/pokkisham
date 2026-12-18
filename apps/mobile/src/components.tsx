import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { brand } from '@pokkisham/ui-tokens';
import { useTheme } from './theme';

export function LogoHeader({
  showDemoBadge = true,
  right,
}: {
  showDemoBadge?: boolean;
  right?: ReactNode;
}) {
  const { c } = useTheme();
  return (
    <View style={styles.row}>
      <View style={[styles.mark, { backgroundColor: '#0f4c45' }]}>
        <View style={styles.diamond} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.wordmark, { color: c.text }]}>{brand.name}</Text>
        <Text style={{ color: c.textMuted, fontSize: 12 }}>{brand.tamilName}</Text>
      </View>
      {showDemoBadge && (
        <View style={[styles.pill, { backgroundColor: c.warningSoft }]}>
          <Text style={{ color: c.warning, fontSize: 11, fontWeight: '600' }}>Demo</Text>
        </View>
      )}
      {right}
    </View>
  );
}

export function DemoBanner({ notice }: { notice: string }) {
  const { c } = useTheme();
  return (
    <View
      accessibilityRole="summary"
      style={[styles.banner, { backgroundColor: c.warningSoft, borderColor: c.warning + '4d' }]}
    >
      <Text style={{ color: c.text, fontSize: 13, lineHeight: 19 }}>
        <Text style={{ color: c.warning, fontWeight: '700' }}>Sample data. </Text>
        {notice}
      </Text>
    </View>
  );
}

export function Card({
  title,
  subtitle,
  children,
}: {
  title?: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const { c } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      {title && <Text style={[styles.cardTitle, { color: c.text }]}>{title}</Text>}
      {subtitle && (
        <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 2 }}>{subtitle}</Text>
      )}
      <View style={title ? { marginTop: 14 } : undefined}>{children}</View>
    </View>
  );
}

export function Stat({
  label,
  value,
  footnote,
  tone,
}: {
  label: string;
  value: string;
  footnote: string;
  tone?: 'positive' | 'negative';
}) {
  const { c } = useTheme();
  const color = tone === 'positive' ? c.positive : tone === 'negative' ? c.negative : c.text;
  return (
    <View style={[styles.card, styles.stat, { backgroundColor: c.surface, borderColor: c.border }]}>
      <Text style={[styles.statLabel, { color: c.textMuted }]}>{label}</Text>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
      <Text style={{ color: c.textMuted, fontSize: 12 }}>{footnote}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  diamond: {
    width: 12,
    height: 12,
    borderWidth: 1.5,
    borderColor: '#d9b45a',
    transform: [{ rotate: '45deg' }],
  },
  wordmark: { fontSize: 15, fontWeight: '600', letterSpacing: 2.5 },
  pill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  banner: { borderWidth: 1, borderRadius: 14, padding: 14 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16 },
  cardTitle: { fontSize: 14, fontWeight: '600' },
  stat: { flex: 1, gap: 6 },
  statLabel: { fontSize: 11, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase' },
  statValue: { fontSize: 22, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
