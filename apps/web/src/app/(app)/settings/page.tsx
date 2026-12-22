import type { Metadata } from 'next';
import { Check, Minus } from 'lucide-react';
import {
  ADMIN_PERMISSIONS,
  DATA_PERMISSIONS,
  PERMISSION_LABELS,
  type Permission,
} from '@pokkisham/shared-types';
import { MfaSettings } from '@/components/settings/mfa-settings';
import {
  CustomRoleForm,
  FamilyReminderSettingsForm,
  FamilySettingsForm,
  PasswordResetLinkForm,
  ProfileForm,
} from '@/components/settings/settings-forms';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { auditLabel } from '@/lib/audit-labels';
import { loadFamilyRoles } from '@/lib/family-data';
import { loadFamilyReminderSettings } from '@/lib/reminder-data';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { requireWorkspace } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Settings' };

const TIME_FORMAT = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});

export default async function SettingsPage() {
  const { user, active, permissions } = await requireWorkspace();
  const familyId = active.familyId;
  const supabase = await createSupabaseServerClient();
  const canAudit = permissions.has('view_audit_log');

  const factors = await supabase.auth.mfa.listFactors();
  const totpFactors = (factors.data?.totp ?? [])
    .filter((factor) => factor.status === 'verified')
    .map((factor) => ({ id: factor.id, name: factor.friendly_name || 'Authenticator app' }));

  const [roles, audit, people, reminderSettings] = await Promise.all([
    loadFamilyRoles(familyId),
    canAudit
      ? supabase
          .from('audit_logs')
          .select('id, action, actor_user_id, created_at')
          .eq('family_id', familyId)
          .order('created_at', { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [] as never[] }),
    canAudit
      ? supabase
          .from('family_members')
          .select('display_name, linked_user_id')
          .eq('family_id', familyId)
      : Promise.resolve({ data: [] as never[] }),
    loadFamilyReminderSettings(familyId),
  ]);
  const nameByUser = new Map(
    (people.data ?? []).flatMap((p) =>
      p.linked_user_id ? [[p.linked_user_id, p.display_name]] : [],
    ),
  );
  const permissionColumns: Permission[] = [...DATA_PERMISSIONS, ...ADMIN_PERMISSIONS];

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" />

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Your account" description={user.email} />
          <CardBody className="space-y-6">
            <ProfileForm displayName={user.displayName} />
            <div className="space-y-2 border-t border-border pt-5">
              <h3 className="text-sm font-medium">Password</h3>
              <p className="text-xs text-text-muted">
                For security, password changes go through a link sent to your email.
              </p>
              <PasswordResetLinkForm />
            </div>
            <div className="space-y-2 border-t border-border pt-5">
              <h3 className="text-sm font-medium">Authenticator</h3>
              <MfaSettings factors={totpFactors} />
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Workspace"
            description={`${active.familyName} · your role: ${active.role.name}`}
          />
          <CardBody>
            {permissions.has('manage_family') ? (
              <FamilySettingsForm
                familyId={familyId}
                familyName={active.familyName}
                baseCurrency={active.baseCurrency}
              />
            ) : (
              <p className="text-sm text-text-muted">
                Only members with the workspace settings permission can change these. Base currency:{' '}
                {active.baseCurrency}.
              </p>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Reminder notices"
          description="Family timezone, due-soon window and in-app notice schedule. Notices never include private titles."
        />
        <CardBody>
          {permissions.has('manage_family') ? (
            <FamilyReminderSettingsForm
              familyId={familyId}
              timezone={reminderSettings.timezone}
              dueSoonDays={reminderSettings.dueSoonDays}
              noticeHour={reminderSettings.noticeHour}
              noticeOffsets={reminderSettings.noticeOffsets}
            />
          ) : (
            <p className="text-sm text-text-muted">
              Timezone {reminderSettings.timezone}. Due soon within {reminderSettings.dueSoonDays}{' '}
              days. Notices after {reminderSettings.noticeHour}:00. Only members with the workspace
              settings permission can change these.
            </p>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Roles and permissions"
          description="Data permissions apply only to records a person can already see. Administration permissions never reveal anyone’s records."
        />
        <CardBody className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="text-left text-xs text-text-muted">
                <th className="py-2 pr-3 font-medium">Role</th>
                {permissionColumns.map((p, i) => (
                  <th
                    key={p}
                    className={`px-2 py-2 text-center font-medium ${i === DATA_PERMISSIONS.length ? 'border-l border-border' : ''}`}
                  >
                    {PERMISSION_LABELS[p]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {roles.map((role) => (
                <tr key={role.id}>
                  <th scope="row" className="py-2.5 pr-3 text-left font-medium">
                    <span className="flex items-center gap-2">
                      {role.name}
                      {role.isCustom && <Badge>Custom</Badge>}
                    </span>
                  </th>
                  {permissionColumns.map((p, i) => (
                    <td
                      key={p}
                      className={`px-2 py-2.5 text-center ${i === DATA_PERMISSIONS.length ? 'border-l border-border' : ''}`}
                    >
                      {role.permissions.includes(p) ? (
                        <Check className="mx-auto size-4 text-primary" aria-label="Yes" />
                      ) : (
                        <Minus className="mx-auto size-4 text-text-subtle" aria-label="No" />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </CardBody>
        {permissions.has('manage_roles') && (
          <CardBody className="border-t border-border pt-5">
            <h3 className="mb-3 text-sm font-medium">Create a custom role</h3>
            <CustomRoleForm familyId={familyId} myPermissions={[...permissions]} />
          </CardBody>
        )}
      </Card>

      {canAudit && (
        <Card>
          <CardHeader
            title="Audit log"
            description="Administrative actions in this workspace (latest 50). Entries cannot be edited or deleted."
          />
          <CardBody className="pt-2">
            <ul className="divide-y divide-border">
              {(audit.data ?? []).map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2.5"
                >
                  <span className="text-sm">
                    <span className="font-medium">
                      {(entry.actor_user_id && nameByUser.get(entry.actor_user_id)) ?? 'Someone'}
                    </span>{' '}
                    {auditLabel(entry.action)}
                  </span>
                  <span className="ml-auto text-xs whitespace-nowrap text-text-muted">
                    {TIME_FORMAT.format(new Date(entry.created_at))}
                  </span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
