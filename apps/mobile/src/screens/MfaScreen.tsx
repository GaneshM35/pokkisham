import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { AssuranceState } from '../assurance';
import { Card, LogoHeader } from '../components';
import { supabase } from '../supabase';
import { useTheme } from '../theme';

export function MfaScreen({
  mode,
  onVerified,
}: {
  mode: Exclude<AssuranceState, 'signed_out' | 'protected'>;
  onVerified: () => void;
}) {
  const { c } = useTheme();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function prepare() {
      if (!supabase) return;
      if (mode === 'challenge') {
        const { data } = await supabase.auth.mfa.listFactors();
        const factor = (data?.totp ?? []).find((item) => item.status === 'verified');
        if (!cancelled) setFactorId(factor?.id ?? null);
        return;
      }
      const listed = await supabase.auth.mfa.listFactors();
      for (const factor of listed.data?.all ?? []) {
        if (factor.factor_type === 'totp' && factor.status === 'unverified') {
          await supabase.auth.mfa.unenroll({ factorId: factor.id });
        }
      }
      const enrolled = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'Authenticator app',
      });
      if (cancelled) return;
      if (enrolled.error || !enrolled.data || enrolled.data.type !== 'totp') {
        setError('Could not start authenticator setup. Try again.');
        return;
      }
      setFactorId(enrolled.data.id);
      setSecret(enrolled.data.totp.secret);
      setQr(enrolled.data.totp.qr_code);
    }
    prepare();
    return () => {
      cancelled = true;
    };
  }, [mode]);

  async function submit() {
    if (!supabase || !factorId) return;
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Enter the 6-digit code from your authenticator.');
      return;
    }
    setBusy(true);
    setError(null);
    const challenge = await supabase.auth.mfa.challenge({ factorId });
    if (challenge.error || !challenge.data) {
      setBusy(false);
      setError('Could not start authenticator verification. Try again.');
      return;
    }
    const verified = await supabase.auth.mfa.verify({
      factorId,
      challengeId: challenge.data.id,
      code: code.trim(),
    });
    setBusy(false);
    if (verified.error) {
      setError('That code is not valid. Try the current code.');
      return;
    }
    setSecret(null);
    setQr(null);
    onVerified();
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
      <View style={{ flex: 1, justifyContent: 'center', padding: 20, gap: 20 }}>
        <LogoHeader showDemoBadge={false} />
        <Card
          title={mode === 'enroll' ? 'Set up an authenticator' : 'Confirm your authenticator'}
          subtitle="Family records stay locked until this step is finished."
        >
          <View style={{ gap: 12 }}>
            {mode === 'enroll' && qr && (
              <Image
                source={{ uri: qr }}
                accessibilityLabel="Authenticator QR code"
                style={{ width: 176, height: 176, alignSelf: 'center' }}
              />
            )}
            {mode === 'enroll' && secret && (
              <Text selectable style={{ color: c.text, fontSize: 13 }}>
                Setup key: {secret}
              </Text>
            )}
            <TextInput
              style={input}
              placeholder="6-digit code"
              placeholderTextColor={c.textSubtle}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              value={code}
              onChangeText={setCode}
              accessibilityLabel="Authenticator code"
            />
            {error && <Text style={{ color: c.negative, fontSize: 13 }}>{error}</Text>}
            {!factorId && !error && <ActivityIndicator />}
            <Pressable
              onPress={submit}
              disabled={busy || !factorId}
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
              <Text style={{ color: c.primaryForeground, fontSize: 15, fontWeight: '600' }}>
                {mode === 'enroll' ? 'Confirm authenticator' : 'Verify'}
              </Text>
            </Pressable>
            <Pressable onPress={() => void supabase?.auth.signOut()} accessibilityRole="button">
              <Text style={{ color: c.textMuted, textAlign: 'center' }}>Sign out</Text>
            </Pressable>
          </View>
        </Card>
      </View>
    </SafeAreaView>
  );
}
