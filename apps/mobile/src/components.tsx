import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { brand } from '@pokkisham/ui-tokens';
import type { MobileFamily } from './session';
import { useTheme } from './theme';

export function ScreenTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ marginTop: 8 }}>
      <Text accessibilityRole="header" style={{ color: c.text, fontSize: 24, fontWeight: '600' }}>
        {title}
      </Text>
      {subtitle && (
        <Text style={{ color: c.textMuted, fontSize: 13, marginTop: 2 }}>{subtitle}</Text>
      )}
    </View>
  );
}

export function Badge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'primary' | 'warning' | 'accent' | 'negative';
}) {
  const { c } = useTheme();
  const palette = {
    neutral: { bg: c.surfaceMuted, fg: c.textMuted },
    primary: { bg: c.primarySoft, fg: c.primary },
    warning: { bg: c.warningSoft, fg: c.warning },
    accent: { bg: c.accentSoft, fg: c.accent },
    negative: { bg: c.negative + '1f', fg: c.negative },
  }[tone];
  return (
    <View style={[styles.pill, { backgroundColor: palette.bg }]}>
      <Text style={{ color: palette.fg, fontSize: 11, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const { c } = useTheme();
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: c.primarySoft },
      ]}
    >
      <Text style={{ color: c.primary, fontSize: Math.round(size * 0.39), fontWeight: '600' }}>
        {name.trim().charAt(0).toUpperCase() || '?'}
      </Text>
    </View>
  );
}

/** Shown only when the account belongs to more than one family. */
export function FamilySwitcher({
  families,
  activeId,
  onSelect,
}: {
  families: MobileFamily[];
  activeId: string | undefined;
  onSelect: (familyId: string) => void;
}) {
  const { c } = useTheme();
  if (families.length < 2) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8 }}
    >
      {families.map((f) => {
        const active = f.familyId === activeId;
        return (
          <Pressable
            key={f.familyId}
            onPress={() => onSelect(f.familyId)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`Switch to ${f.familyName}`}
            style={{
              borderRadius: 999,
              borderWidth: 1,
              borderColor: active ? c.primary : c.border,
              backgroundColor: active ? c.primarySoft : c.surface,
              paddingHorizontal: 14,
              paddingVertical: 7,
            }}
          >
            <Text style={{ color: active ? c.primary : c.text, fontSize: 13, fontWeight: '500' }}>
              {f.familyName}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Message({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  return <Text style={{ color: c.textMuted, fontSize: 13, lineHeight: 19 }}>{children}</Text>;
}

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
  action,
  footer,
  children,
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
}) {
  const { c } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      {(title || action) && (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
          <View style={{ flex: 1 }}>
            {title && <Text style={[styles.cardTitle, { color: c.text }]}>{title}</Text>}
            {subtitle && (
              <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 2 }}>{subtitle}</Text>
            )}
          </View>
          {action}
        </View>
      )}
      {children != null && (
        <View style={title || action ? { marginTop: 14 } : undefined}>{children}</View>
      )}
      {footer != null && (
        <View
          style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border }}
        >
          {typeof footer === 'string' ? (
            <Text style={{ color: c.textMuted, fontSize: 12, lineHeight: 17 }}>{footer}</Text>
          ) : (
            footer
          )}
        </View>
      )}
    </View>
  );
}

export function Stat({
  label,
  value,
  footnote,
  tone,
  emphasis = false,
}: {
  label: string;
  value: string;
  footnote: string;
  tone?: 'positive' | 'negative';
  emphasis?: boolean;
}) {
  const { c } = useTheme();
  const color = tone === 'positive' ? c.positive : tone === 'negative' ? c.negative : c.text;
  return (
    <View
      style={[
        styles.card,
        styles.stat,
        { backgroundColor: c.surface, borderColor: emphasis ? c.primary + '40' : c.border },
      ]}
    >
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
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  screen: { padding: 16, gap: 12, paddingBottom: 32 },
  banner: { borderWidth: 1, borderRadius: 14, padding: 14 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16 },
  cardTitle: { fontSize: 14, fontWeight: '600' },
  stat: { flex: 1, gap: 6 },
  statLabel: { fontSize: 11, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase' },
  statValue: { fontSize: 22, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
