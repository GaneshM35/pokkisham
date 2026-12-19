import { useCallback, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ActionResult } from './actions';
import { useTheme } from './theme';

/** Runs an action, tracking its result and whether it is in flight. */
export function useAction<A extends unknown[], T>(run: (...args: A) => Promise<ActionResult<T>>) {
  const [result, setResult] = useState<ActionResult<T> | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = useCallback(
    async (...args: A) => {
      setBusy(true);
      const next = await run(...args);
      setResult(next);
      setBusy(false);
      return next;
    },
    [run],
  );
  const reset = useCallback(() => setResult(null), []);
  return { result, busy, submit, reset };
}

export function fieldError(result: ActionResult<unknown> | null, field: string) {
  return result && !result.ok ? result.fieldErrors?.[field] : undefined;
}

function Label({ text }: { text: string }) {
  const { c } = useTheme();
  return <Text style={{ color: c.text, fontSize: 13, fontWeight: '500' }}>{text}</Text>;
}

/** The field's error if there is one, otherwise its hint. */
function Helper({ hint, error }: { hint?: string; error?: string }) {
  const { c } = useTheme();
  if (error) return <Text style={{ color: c.negative, fontSize: 12 }}>{error}</Text>;
  if (hint) return <Text style={{ color: c.textMuted, fontSize: 12 }}>{hint}</Text>;
  return null;
}

export function TextField({
  label,
  hint,
  error,
  ...input
}: { label: string; hint?: string; error?: string } & TextInputProps) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Label text={label} />
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.textSubtle}
        {...input}
        style={{
          borderWidth: 1,
          borderColor: error ? c.negative : c.border,
          backgroundColor: c.surface,
          color: c.text,
          borderRadius: 8,
          paddingHorizontal: 12,
          height: 44,
          fontSize: 15,
        }}
      />
      <Helper hint={hint} error={error} />
    </View>
  );
}

export interface Option {
  value: string;
  label: string;
}

/** Native stand-in for a `<select>`: shows the choice and opens a list. */
export function PickerField({
  label,
  hint,
  error,
  value,
  options,
  onChange,
  placeholder = 'Choose…',
  compact = false,
}: {
  label: string;
  hint?: string;
  error?: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  placeholder?: string;
  compact?: boolean;
}) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);
  return (
    <View style={{ gap: 6 }}>
      {!compact && <Label text={label} />}
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label ?? placeholder}`}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          borderWidth: 1,
          borderColor: error ? c.negative : c.border,
          backgroundColor: c.surface,
          borderRadius: 8,
          paddingHorizontal: 12,
          height: compact ? 34 : 44,
        }}
      >
        <Text
          style={{ flex: 1, color: selected ? c.text : c.textSubtle, fontSize: compact ? 13 : 15 }}
          numberOfLines={1}
        >
          {selected?.label ?? placeholder}
        </Text>
        <Ionicons name="chevron-down" size={16} color={c.textSubtle} />
      </Pressable>
      {!compact && <Helper hint={hint} error={error} />}

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable
          onPress={() => setOpen(false)}
          style={{ flex: 1, backgroundColor: '#0008', justifyContent: 'flex-end' }}
          accessibilityLabel="Close"
        >
          <SafeAreaView edges={['bottom']} style={{ backgroundColor: c.surface }}>
            <Text
              style={{ color: c.textMuted, fontSize: 13, fontWeight: '600', padding: 16 }}
              accessibilityRole="header"
            >
              {label}
            </Text>
            <ScrollView style={{ maxHeight: 360 }}>
              {options.map((o) => (
                <Pressable
                  key={o.value}
                  onPress={() => {
                    setOpen(false);
                    if (o.value !== value) onChange(o.value);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: o.value === value }}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                    borderTopWidth: 1,
                    borderTopColor: c.border,
                    backgroundColor: pressed ? c.surfaceMuted : 'transparent',
                  })}
                >
                  <Text style={{ flex: 1, color: c.text, fontSize: 15 }}>{o.label}</Text>
                  {o.value === value && <Ionicons name="checkmark" size={18} color={c.primary} />}
                </Pressable>
              ))}
            </ScrollView>
          </SafeAreaView>
        </Pressable>
      </Modal>
    </View>
  );
}

export function Checkbox({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={() => onChange(!checked)}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, opacity: disabled ? 0.45 : 1 }}
    >
      <Ionicons
        name={checked ? 'checkbox' : 'square-outline'}
        size={22}
        color={checked ? c.primary : c.textSubtle}
      />
      <Text style={{ color: c.text, fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button({
  children,
  onPress,
  busy = false,
  busyLabel,
  variant = 'primary',
  size = 'md',
  disabled = false,
  icon,
}: {
  children: string;
  onPress: () => void;
  busy?: boolean;
  busyLabel?: string;
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  disabled?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const { c } = useTheme();
  const look = {
    primary: { bg: c.primary, fg: c.primaryForeground, border: c.primary },
    secondary: { bg: c.surface, fg: c.text, border: c.border },
    danger: { bg: c.surface, fg: c.negative, border: c.border },
    ghost: { bg: 'transparent', fg: c.textMuted, border: 'transparent' },
  }[variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || disabled}
      accessibilityRole="button"
      accessibilityState={{ busy, disabled }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        alignSelf: size === 'sm' ? 'flex-start' : 'stretch',
        height: size === 'sm' ? 34 : 44,
        paddingHorizontal: size === 'sm' ? 12 : 16,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: look.border,
        backgroundColor: look.bg,
        opacity: busy || disabled ? 0.6 : pressed ? 0.85 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator size="small" color={look.fg} />
      ) : icon ? (
        <Ionicons name={icon} size={16} color={look.fg} />
      ) : null}
      <Text style={{ color: look.fg, fontSize: size === 'sm' ? 13 : 15, fontWeight: '600' }}>
        {busy && busyLabel ? busyLabel : children}
      </Text>
    </Pressable>
  );
}

export function FormMessage({ result }: { result: ActionResult<unknown> | null }) {
  const { c } = useTheme();
  if (!result || (result.ok && !result.message)) return null;
  return (
    <Text
      accessibilityLiveRegion="polite"
      style={{ color: result.ok ? c.positive : c.negative, fontSize: 13, lineHeight: 18 }}
    >
      {result.message}
    </Text>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: c.text, fontSize: 14, fontWeight: '500' }}>{title}</Text>
      {children}
    </View>
  );
}
