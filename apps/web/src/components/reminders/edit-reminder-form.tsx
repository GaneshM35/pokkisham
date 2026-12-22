'use client';

import { useActionState } from 'react';
import { STANDALONE_REMINDER_KINDS } from '@pokkisham/validation';
import { updateReminder } from '@/app/(app)/calendar/actions';
import { FormMessage, SubmitButton, fieldError } from '@/components/forms/form-controls';
import { NoticeOffsetFields } from '@/components/reminders/notice-offset-fields';
import { SelectField, TextField } from '@/components/ui/field';
import type { DocumentPerson } from '@/lib/document-data';
import type { ReminderDetail } from '@/lib/reminder-data';
import { reminderKindLabel } from '@/lib/reminder-labels';
import { IDLE } from '@/lib/action-state';

export function EditReminderForm({
  reminder,
  people,
}: {
  reminder: ReminderDetail;
  people: DocumentPerson[];
}) {
  const [state, action] = useActionState(updateReminder, IDLE);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="reminderId" value={reminder.id} />
      <FormMessage state={state} />
      {reminder.generated ? (
        <>
          <input type="hidden" name="title" value={reminder.title} />
          <input type="hidden" name="kind" value={reminder.kind} />
          <p className="text-sm text-text-muted">
            This reminder follows the document date. Change the document expiry or renewal date to
            reschedule it.
          </p>
        </>
      ) : (
        <>
          <TextField
            label="Title"
            name="title"
            defaultValue={reminder.title}
            required
            error={fieldError(state, 'title')}
          />
          <SelectField label="Kind" name="kind" defaultValue={reminder.kind}>
            {STANDALONE_REMINDER_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {reminderKindLabel(kind)}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Due date"
            name="dueOn"
            type="date"
            defaultValue={reminder.dueOn}
            required
            error={fieldError(state, 'dueOn')}
          />
        </>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Due time"
          name="dueTime"
          type="time"
          defaultValue={reminder.dueTime?.slice(0, 5) ?? ''}
          error={fieldError(state, 'dueTime')}
        />
        <TextField
          label="Timezone"
          name="timezone"
          defaultValue={reminder.timezone}
          error={fieldError(state, 'timezone')}
        />
      </div>
      <label className="block space-y-1.5 text-sm">
        <span className="font-medium">Description</span>
        <textarea
          name="description"
          rows={3}
          maxLength={2000}
          defaultValue={reminder.description ?? ''}
          className="block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm"
        />
      </label>
      <SelectField
        label="Assign to"
        name="assignedToMemberId"
        defaultValue={reminder.assignedToMemberId ?? ''}
        hint="Assignment does not grant access."
      >
        <option value="">Unassigned</option>
        {people.map((person) => (
          <option key={person.id} value={person.id}>
            {person.displayName}
          </option>
        ))}
      </SelectField>
      <NoticeOffsetFields selected={reminder.noticeOffsets} />
      <SubmitButton pendingLabel="Saving…">Save reminder</SubmitButton>
    </form>
  );
}
