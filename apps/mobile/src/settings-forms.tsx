import { useState } from 'react';
import { Text, View } from 'react-native';
import {
  ADMIN_PERMISSIONS,
  DATA_PERMISSIONS,
  PERMISSION_LABELS,
  SUPPORTED_CURRENCIES,
  type Permission,
} from '@pokkisham/shared-types';
import { DEFAULT_NOTICE_OFFSETS } from '@pokkisham/validation';
import {
  createCustomRole,
  sendMyPasswordResetLink,
  updateFamilyReminderSettings,
  updateFamilySettings,
  updateProfile,
} from './actions';
import {
  Button,
  Checkbox,
  FormMessage,
  PickerField,
  TextField,
  fieldError,
  useAction,
} from './forms';
import { useTheme } from './theme';

export function ProfileForm({
  userId,
  displayName,
  onDone,
}: {
  userId: string;
  displayName: string;
  onDone: () => void;
}) {
  const [name, setName] = useState(displayName);
  const { result, busy, submit } = useAction(updateProfile);
  return (
    <View style={{ gap: 12 }}>
      <TextField
        label="Display name"
        value={name}
        onChangeText={setName}
        hint="Your account name. Each family can also know you by a different name."
        error={fieldError(result, 'displayName')}
      />
      <FormMessage result={result} />
      <Button
        size="sm"
        variant="secondary"
        busy={busy}
        busyLabel="Saving…"
        onPress={async () => {
          if ((await submit(userId, { displayName: name })).ok) onDone();
        }}
      >
        Save profile
      </Button>
    </View>
  );
}

export function PasswordResetLinkForm({ email }: { email: string }) {
  const { result, busy, submit } = useAction(sendMyPasswordResetLink);
  return (
    <View style={{ gap: 12 }}>
      <FormMessage result={result} />
      <Button
        size="sm"
        variant="secondary"
        busy={busy}
        busyLabel="Sending…"
        onPress={() => void submit(email)}
      >
        Email me a password reset link
      </Button>
    </View>
  );
}

export function FamilySettingsForm({
  familyId,
  familyName,
  baseCurrency,
  onDone,
}: {
  familyId: string;
  familyName: string;
  baseCurrency: string;
  onDone: () => void;
}) {
  const [name, setName] = useState(familyName);
  const [currency, setCurrency] = useState(baseCurrency);
  const { result, busy, submit } = useAction(updateFamilySettings);
  return (
    <View style={{ gap: 12 }}>
      <TextField
        label="Family name"
        value={name}
        onChangeText={setName}
        error={fieldError(result, 'familyName')}
      />
      <PickerField
        label="Base currency"
        value={currency}
        onChange={setCurrency}
        hint="Totals are reported in this currency."
        options={SUPPORTED_CURRENCIES.map((c) => ({ value: c, label: c }))}
      />
      <FormMessage result={result} />
      <Button
        size="sm"
        variant="secondary"
        busy={busy}
        busyLabel="Saving…"
        onPress={async () => {
          const next = await submit({ familyId, familyName: name, baseCurrency: currency });
          if (next.ok) onDone();
        }}
      >
        Save workspace
      </Button>
    </View>
  );
}

export function FamilyReminderSettingsForm({
  familyId,
  timezone,
  dueSoonDays,
  noticeHour,
  noticeOffsets,
  onDone,
}: {
  familyId: string;
  timezone: string;
  dueSoonDays: number;
  noticeHour: number;
  noticeOffsets: number[];
  onDone: () => void;
}) {
  const [zone, setZone] = useState(timezone);
  const [soon, setSoon] = useState(String(dueSoonDays));
  const [hour, setHour] = useState(String(noticeHour));
  const [offsets, setOffsets] = useState(noticeOffsets);
  const { result, busy, submit } = useAction(updateFamilyReminderSettings);
  const offsetOptions = [...new Set([...DEFAULT_NOTICE_OFFSETS, ...noticeOffsets])].sort(
    (a, b) => b - a,
  );
  return (
    <View style={{ gap: 12 }}>
      <TextField
        label="Family timezone"
        value={zone}
        onChangeText={setZone}
        hint="Due dates stay date-only. Notices use this timezone and the notice hour."
        error={fieldError(result, 'timezone')}
      />
      <TextField
        label="Due-soon days"
        value={soon}
        onChangeText={setSoon}
        keyboardType="number-pad"
        error={fieldError(result, 'dueSoonDays')}
      />
      <TextField
        label="Notice hour"
        value={hour}
        onChangeText={setHour}
        keyboardType="number-pad"
        hint="Family-local hour, 0 to 23."
        error={fieldError(result, 'noticeHour')}
      />
      {offsetOptions.map((offset) => (
        <Checkbox
          key={offset}
          label={offset === 0 ? 'Due date' : offset === 1 ? '1 day' : `${offset} days`}
          checked={offsets.includes(offset)}
          onChange={(checked) =>
            setOffsets((current) =>
              checked ? [...current, offset] : current.filter((value) => value !== offset),
            )
          }
        />
      ))}
      {fieldError(result, 'noticeOffsets') && (
        <Text style={{ color: '#b42318', fontSize: 12 }}>
          {fieldError(result, 'noticeOffsets')}
        </Text>
      )}
      <FormMessage result={result} />
      <Button
        size="sm"
        variant="secondary"
        busy={busy}
        busyLabel="Saving…"
        onPress={async () => {
          const next = await submit({
            familyId,
            timezone: zone,
            dueSoonDays: soon,
            noticeHour: hour,
            noticeOffsets: offsets,
          });
          if (next.ok) onDone();
        }}
      >
        Save reminder settings
      </Button>
    </View>
  );
}

export function CustomRoleForm({
  familyId,
  myPermissions,
  onDone,
}: {
  familyId: string;
  myPermissions: Permission[];
  onDone: () => void;
}) {
  const { c } = useTheme();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selected, setSelected] = useState<Permission[]>([]);
  const { result, busy, submit } = useAction(createCustomRole);
  const groups = [
    { title: 'Data', keys: DATA_PERMISSIONS },
    { title: 'Administration', keys: ADMIN_PERMISSIONS },
  ];

  async function onSubmit() {
    const next = await submit({ familyId, name, description, permissions: selected });
    if (next.ok) {
      setName('');
      setDescription('');
      setSelected([]);
      onDone();
    }
  }

  return (
    <View style={{ gap: 14 }}>
      <TextField
        label="Role name"
        value={name}
        onChangeText={setName}
        error={fieldError(result, 'name')}
      />
      <TextField
        label="Description"
        value={description}
        onChangeText={setDescription}
        placeholder="Optional"
        error={fieldError(result, 'description')}
      />
      <View style={{ gap: 4 }}>
        <Text style={{ color: c.text, fontSize: 13, fontWeight: '500' }}>Permissions</Text>
        <Text style={{ color: c.textMuted, fontSize: 12, lineHeight: 17 }}>
          You can only grant permissions you hold. None of these lets anyone see another member’s
          private records.
        </Text>
      </View>
      {groups.map((group) => (
        <View key={group.title} style={{ gap: 8 }}>
          <Text
            style={{
              color: c.textSubtle,
              fontSize: 11,
              fontWeight: '600',
              letterSpacing: 0.6,
              textTransform: 'uppercase',
            }}
          >
            {group.title}
          </Text>
          {group.keys.map((key) => (
            <Checkbox
              key={key}
              label={PERMISSION_LABELS[key]}
              checked={selected.includes(key)}
              disabled={!myPermissions.includes(key)}
              onChange={(on) => setSelected((s) => (on ? [...s, key] : s.filter((p) => p !== key)))}
            />
          ))}
        </View>
      ))}
      {fieldError(result, 'permissions') && (
        <Text style={{ color: c.negative, fontSize: 12 }}>{fieldError(result, 'permissions')}</Text>
      )}
      <FormMessage result={result} />
      <Button size="sm" variant="secondary" busy={busy} busyLabel="Creating…" onPress={onSubmit}>
        Create role
      </Button>
    </View>
  );
}
