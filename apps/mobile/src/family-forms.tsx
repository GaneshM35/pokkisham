import { useState } from 'react';
import { Alert, Share, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { formatDate } from '@pokkisham/business-logic';
import {
  addPerson,
  changeMemberRole,
  createInvitation,
  leaveFamily,
  revokeInvitation,
  revokeMembership,
  type InviteResult,
} from './actions';
import { Button, FormMessage, PickerField, TextField, fieldError, useAction } from './forms';
import { useTheme } from './theme';

export interface RoleOption {
  id: string;
  name: string;
}

export interface PersonOption {
  id: string;
  name: string;
}

function confirm(title: string, message: string, action: string, onConfirm: () => void) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ]);
}

export function InviteForm({
  familyId,
  roles,
  linkablePeople,
  onDone,
}: {
  familyId: string;
  roles: RoleOption[];
  linkablePeople: PersonOption[];
  onDone: () => void;
}) {
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState(roles[0]?.id ?? '');
  const [memberId, setMemberId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [relationship, setRelationship] = useState('');
  const { result, busy, submit } = useAction(createInvitation);

  async function onSubmit() {
    const next = await submit({ familyId, email, roleId, memberId, displayName, relationship });
    if (next.ok) {
      setEmail('');
      setDisplayName('');
      setRelationship('');
      setMemberId('');
      onDone();
    }
  }

  return (
    <View style={{ gap: 14 }}>
      <TextField
        label="Email address"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoComplete="off"
        keyboardType="email-address"
        error={fieldError(result, 'email')}
      />
      <PickerField
        label="Role"
        value={roleId}
        onChange={setRoleId}
        options={roles.map((r) => ({ value: r.id, label: r.name }))}
        error={fieldError(result, 'roleId')}
      />
      {linkablePeople.length > 0 && (
        <PickerField
          label="Who is this?"
          value={memberId}
          onChange={setMemberId}
          hint="Link a login to someone already in the family (they keep their ownership), or add a new person."
          options={[
            { value: '', label: 'A new person' },
            ...linkablePeople.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
      )}
      {memberId === '' && (
        <>
          <TextField
            label="Their name"
            value={displayName}
            onChangeText={setDisplayName}
            error={fieldError(result, 'displayName')}
          />
          <TextField
            label="Relationship"
            value={relationship}
            onChangeText={setRelationship}
            placeholder="e.g. Spouse"
            error={fieldError(result, 'relationship')}
          />
        </>
      )}
      {result && !result.ok && <FormMessage result={result} />}
      <Button onPress={onSubmit} busy={busy} busyLabel="Creating link…">
        Create invitation link
      </Button>
      {result?.ok && result.data && <InviteLink result={result.data} />}
    </View>
  );
}

function InviteLink({ result }: { result: InviteResult }) {
  const { c } = useTheme();
  const [copied, setCopied] = useState(false);
  return (
    <View
      style={{
        gap: 10,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: c.primary + '4d',
        backgroundColor: c.primarySoft,
        padding: 14,
      }}
    >
      <Text style={{ color: c.text, fontSize: 14, fontWeight: '500' }}>
        Invitation link for {result.email}
      </Text>
      <Text
        selectable
        style={{
          color: c.text,
          fontSize: 12,
          fontFamily: 'Courier',
          backgroundColor: c.surface,
          borderColor: c.border,
          borderWidth: 1,
          borderRadius: 6,
          padding: 8,
        }}
      >
        {result.link}
      </Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          size="sm"
          variant="secondary"
          icon={copied ? 'checkmark' : 'copy-outline'}
          onPress={async () => {
            await Clipboard.setStringAsync(result.link);
            setCopied(true);
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon="share-outline"
          onPress={() => void Share.share({ message: result.link })}
        >
          Share
        </Button>
      </View>
      <Text style={{ color: c.textMuted, fontSize: 12, lineHeight: 17 }}>
        Send it privately. It works once, only for {result.email}, until{' '}
        {formatDate(result.expiresAt.slice(0, 10))}. It is shown only now — create a new one if it
        is lost.
      </Text>
    </View>
  );
}

export function AddPersonForm({ familyId, onDone }: { familyId: string; onDone: () => void }) {
  const [displayName, setDisplayName] = useState('');
  const [relationship, setRelationship] = useState('');
  const { result, busy, submit } = useAction(addPerson);

  async function onSubmit() {
    const next = await submit({ familyId, displayName, relationship });
    if (next.ok) {
      setDisplayName('');
      setRelationship('');
      onDone();
    }
  }

  return (
    <View style={{ gap: 14 }}>
      <TextField
        label="Name"
        value={displayName}
        onChangeText={setDisplayName}
        error={fieldError(result, 'displayName')}
      />
      <TextField
        label="Relationship"
        value={relationship}
        onChangeText={setRelationship}
        placeholder="e.g. Mother, Son"
        error={fieldError(result, 'relationship')}
      />
      <FormMessage result={result} />
      <Button variant="secondary" onPress={onSubmit} busy={busy} busyLabel="Adding…">
        Add person
      </Button>
    </View>
  );
}

export function RoleSelect({
  membershipId,
  currentRoleId,
  roles,
  personName,
  onDone,
}: {
  membershipId: string;
  currentRoleId: string;
  roles: RoleOption[];
  personName: string;
  onDone: () => void;
}) {
  const { result, submit } = useAction(changeMemberRole);
  return (
    <View style={{ gap: 4, minWidth: 130 }}>
      <PickerField
        compact
        label={`Role for ${personName}`}
        value={currentRoleId}
        options={roles.map((r) => ({ value: r.id, label: r.name }))}
        onChange={async (roleId) => {
          if ((await submit(membershipId, roleId)).ok) onDone();
        }}
      />
      {result && !result.ok && <FormMessage result={result} />}
    </View>
  );
}

export function RevokeAccessButton({
  membershipId,
  personName,
  onDone,
}: {
  membershipId: string;
  personName: string;
  onDone: () => void;
}) {
  const { result, busy, submit } = useAction(revokeMembership);
  return (
    <View style={{ gap: 4 }}>
      <Button
        size="sm"
        variant="danger"
        busy={busy}
        busyLabel="Removing…"
        onPress={() =>
          confirm(
            'Remove access?',
            `Remove ${personName}’s access? Their records, legal ownership and history stay unchanged.`,
            'Remove access',
            async () => {
              if ((await submit(membershipId)).ok) onDone();
            },
          )
        }
      >
        Remove access
      </Button>
      {result && !result.ok && <FormMessage result={result} />}
    </View>
  );
}

export function RevokeInvitationButton({
  invitationId,
  onDone,
}: {
  invitationId: string;
  onDone: () => void;
}) {
  const { result, busy, submit } = useAction(revokeInvitation);
  return (
    <View style={{ gap: 4, alignItems: 'flex-end' }}>
      <Button
        size="sm"
        variant="ghost"
        busy={busy}
        busyLabel="Cancelling…"
        onPress={async () => {
          if ((await submit(invitationId)).ok) onDone();
        }}
      >
        Cancel
      </Button>
      {result && !result.ok && <FormMessage result={result} />}
    </View>
  );
}

export function LeaveFamilyButton({
  familyId,
  familyName,
  onDone,
}: {
  familyId: string;
  familyName: string;
  onDone: () => void;
}) {
  const { result, busy, submit } = useAction(leaveFamily);
  return (
    <View style={{ gap: 4 }}>
      <Button
        size="sm"
        variant="ghost"
        busy={busy}
        busyLabel="Leaving…"
        onPress={() =>
          confirm(
            'Leave family?',
            `Leave ${familyName}? You will lose access immediately. Records you own stay in the family.`,
            'Leave family',
            async () => {
              if ((await submit(familyId)).ok) onDone();
            },
          )
        }
      >
        Leave family
      </Button>
      {result && !result.ok && <FormMessage result={result} />}
    </View>
  );
}
