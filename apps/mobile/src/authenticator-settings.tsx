import { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Button } from './forms';
import { supabase } from './supabase';
import { useTheme } from './theme';

export function AuthenticatorSettings() {
  const { c } = useTheme();
  const [factors, setFactors] = useState<{ id: string; name: string }[]>([]);
  const [secret, setSecret] = useState<string | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  async function reload() {
    if (!supabase) return;
    const { data } = await supabase.auth.mfa.listFactors();
    setFactors(
      (data?.totp ?? [])
        .filter((factor) => factor.status === 'verified')
        .map((factor) => ({ id: factor.id, name: factor.friendly_name || 'Authenticator app' })),
    );
  }

  useEffect(() => {
    let cancelled = false;
    supabase?.auth.mfa.listFactors().then(({ data }) => {
      if (cancelled) return;
      setFactors(
        (data?.totp ?? [])
          .filter((factor) => factor.status === 'verified')
          .map((factor) => ({ id: factor.id, name: factor.friendly_name || 'Authenticator app' })),
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function startAdd() {
    if (!supabase) return;
    setMessage(null);
    const enrolled = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Backup authenticator',
    });
    if (enrolled.error || !enrolled.data || enrolled.data.type !== 'totp') {
      setMessage('Could not start authenticator setup.');
      return;
    }
    setFactorId(enrolled.data.id);
    setSecret(enrolled.data.totp.secret);
  }

  async function confirmAdd() {
    if (!supabase || !factorId) return;
    const challenge = await supabase.auth.mfa.challenge({ factorId });
    if (challenge.error || !challenge.data) {
      setMessage('Could not verify that authenticator.');
      return;
    }
    const verified = await supabase.auth.mfa.verify({
      factorId,
      challengeId: challenge.data.id,
      code: code.trim(),
    });
    if (verified.error) {
      setMessage('That code is not valid.');
      return;
    }
    setSecret(null);
    setFactorId(null);
    setCode('');
    await reload();
  }

  async function remove(id: string) {
    if (!supabase) return;
    const { error } = await supabase.auth.mfa.unenroll({ factorId: id });
    if (error) {
      setMessage('Could not remove that authenticator.');
      return;
    }
    await supabase.auth.refreshSession();
    await reload();
  }

  return (
    <View style={{ gap: 8 }}>
      {factors.map((factor) => (
        <View key={factor.id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ color: c.text }}>{factor.name}</Text>
          <Button variant="danger" onPress={() => void remove(factor.id)}>
            Remove
          </Button>
        </View>
      ))}
      {secret ? (
        <View style={{ gap: 8 }}>
          <Text selectable style={{ color: c.text, fontSize: 13 }}>
            Setup key: {secret}
          </Text>
          <TextInput
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            placeholder="6-digit code"
            placeholderTextColor={c.textSubtle}
            accessibilityLabel="Authenticator code"
            style={{
              borderWidth: 1,
              borderColor: c.border,
              color: c.text,
              borderRadius: 8,
              paddingHorizontal: 12,
              height: 44,
            }}
          />
          <Button onPress={() => void confirmAdd()}>Confirm authenticator</Button>
        </View>
      ) : (
        <Button variant="secondary" onPress={() => void startAdd()}>
          Add another authenticator
        </Button>
      )}
      {message && <Text style={{ color: c.negative, fontSize: 13 }}>{message}</Text>}
    </View>
  );
}
