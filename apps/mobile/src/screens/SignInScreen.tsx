import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { brand } from '@pokkisham/ui-tokens';
import { signInSchema } from '@pokkisham/validation';
import { Card, LogoHeader } from '../components';
import { supabase } from '../supabase';
import { useTheme } from '../theme';

export function SignInScreen() {
  const { c } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!supabase) return;
    const parsed = signInSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check your details');
      return;
    }
    setBusy(true);
    setError(null);
    const { error: authError } = await supabase.auth.signInWithPassword(parsed.data);
    setBusy(false);
    if (authError) {
      setError(
        authError.code === 'email_not_confirmed'
          ? 'Confirm your email address first — check your inbox.'
          : 'Email or password is incorrect.',
      );
    }
  }

  const input = {
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    color: c.text,
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 44,
    fontSize: 15,
  } as const;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, justifyContent: 'center', padding: 20, gap: 20 }}
      >
        <LogoHeader showDemoBadge={false} />
        <Card title="Sign in" subtitle="Welcome back to your family’s treasury.">
          <View style={{ gap: 12 }}>
            <TextInput
              style={input}
              placeholder="Email"
              placeholderTextColor={c.textSubtle}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
              value={email}
              onChangeText={setEmail}
              accessibilityLabel="Email"
            />
            <TextInput
              style={input}
              placeholder="Password"
              placeholderTextColor={c.textSubtle}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              value={password}
              onChangeText={setPassword}
              onSubmitEditing={submit}
              accessibilityLabel="Password"
            />
            {error && <Text style={{ color: c.negative, fontSize: 13 }}>{error}</Text>}
            <Pressable
              onPress={submit}
              disabled={busy}
              accessibilityRole="button"
              style={{
                height: 44,
                borderRadius: 8,
                backgroundColor: c.primary,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: busy ? 0.7 : 1,
              }}
            >
              {busy ? (
                <ActivityIndicator color={c.primaryForeground} />
              ) : (
                <Text style={{ color: c.primaryForeground, fontSize: 15, fontWeight: '600' }}>
                  Sign in
                </Text>
              )}
            </Pressable>
            <Text style={{ color: c.textMuted, fontSize: 12, lineHeight: 18 }}>
              Create an account, reset your password or accept an invitation on the Pokkisham web
              app. Then sign in here with the same account.
            </Text>
          </View>
        </Card>
        <Text style={{ color: c.textSubtle, fontSize: 11, textAlign: 'center' }}>
          {brand.tagline}
        </Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
