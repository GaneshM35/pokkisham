'use client';

import { useRouter } from 'next/navigation';
import { useActionState } from 'react';
import { PRIVACY_LEVELS, PRIVACY_LEVEL_LABELS } from '@pokkisham/shared-types';
import { DEFAULT_NOTICE_OFFSETS, STANDALONE_REMINDER_KINDS } from '@pokkisham/validation';
import { createReminder } from '@/app/(app)/calendar/actions';
import { FormMessage, fieldError } from '@/components/forms/form-controls';
import { NoticeOffsetFields } from '@/components/reminders/notice-offset-fields';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import type { DocumentPerson } from '@/lib/document-data';
import { reminderKindLabel } from '@/lib/reminder-labels';
import { IDLE, type ActionState } from '@/lib/action-state';

export function CreateReminderForm({
  familyId,
  currentMemberId,
  people,
  timezone,
}: {
  familyId: string;
  currentMemberId: string;
  people: DocumentPerson[];
  timezone: string;
}) {
  const router = useRouter();
  const [state, action] = useActionState(
    async (prev: ActionState<{ reminderId: string }>, formData: FormData) => {
      const result = await createReminder(prev, formData);
      if (result.status === 'success' && result.data?.reminderId) {
        router.push(`/calendar/${result.data.reminderId}`);
      }
      return result;
    },
    IDLE,
  );

  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="familyId" value={familyId} />
      <FormMessage state={state} />
      <TextField label="Title" name="title" required error={fieldError(state, 'title')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Kind" name="kind" required error={fieldError(state, 'kind')}>
          {STANDALONE_REMINDER_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {reminderKindLabel(kind)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Privacy" name="privacy" defaultValue="private">
          {PRIVACY_LEVELS.map((privacy) => (
            <option key={privacy} value={privacy}>
              {PRIVACY_LEVEL_LABELS[privacy]}
            </option>
          ))}
        </SelectField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Due date"
          name="dueOn"
          type="date"
          required
          error={fieldError(state, 'dueOn')}
          hint="Date-only. This is not converted between timezones."
        />
        <TextField
          label="Due time"
          name="dueTime"
          type="time"
          error={fieldError(state, 'dueTime')}
        />
      </div>
      <TextField
        label="Timezone"
        name="timezone"
        defaultValue={timezone}
        error={fieldError(state, 'timezone')}
        hint="Used to decide what “today” means. The due date itself stays a calendar date."
      />
      <label className="block space-y-1.5 text-sm">
        <span className="font-medium">Description</span>
        <textarea
          name="description"
          rows={3}
          maxLength={2000}
          className="block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
        />
      </label>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Legal owners</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {people.map((person) => (
            <label key={person.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="ownerMemberIds"
                value={person.id}
                defaultChecked={person.id === currentMemberId}
              />
              {person.displayName}
            </label>
          ))}
        </div>
        {fieldError(state, 'ownerMemberIds') && (
          <p className="text-xs text-negative">{fieldError(state, 'ownerMemberIds')}</p>
        )}
      </fieldset>
      <SelectField
        label="Assign to"
        name="assignedToMemberId"
        defaultValue=""
        hint="Assignment does not grant access. The person must already be allowed to see this reminder."
        error={fieldError(state, 'assignedToMemberId')}
      >
        <option value="">Unassigned</option>
        {people.map((person) => (
          <option key={person.id} value={person.id}>
            {person.displayName}
          </option>
        ))}
      </SelectField>
      <NoticeOffsetFields selected={[...DEFAULT_NOTICE_OFFSETS]} />
      {fieldError(state, 'noticeOffsets') && (
        <p className="text-xs text-negative">{fieldError(state, 'noticeOffsets')}</p>
      )}
      <Button type="submit" disabled={state.status === 'success'}>
        Save reminder
      </Button>
    </form>
  );
}
