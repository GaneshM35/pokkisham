/**
 * Supabase database type map for the tables and RPCs clients can use.
 *
 * Hand-maintained to match backend/supabase/migrations. Once the project is
 * linked, it can be regenerated with:
 *   npx supabase gen types typescript --linked --schema public \
 *     --workdir backend > packages/shared-types/src/database.ts
 *
 * Clients have SELECT only (plus their own display name); every other write is
 * an RPC, so Insert types are intentionally empty.
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type NoWrites = Record<string, never>;

interface Rel<
  Name extends string,
  Cols extends string[],
  Ref extends string,
  RefCols extends string[],
> {
  foreignKeyName: Name;
  columns: Cols;
  isOneToOne: false;
  referencedRelation: Ref;
  referencedColumns: RefCols;
}

export type MembershipStatus = 'active' | 'revoked';
export type RoleKind = 'admin' | 'member' | 'viewer' | 'custom';
export type PermissionCategory = 'data' | 'administration';
export type RecordPrivacy = 'private' | 'shared' | 'family' | 'admin_only';
export type DocumentCategory =
  | 'identity'
  | 'insurance'
  | 'property'
  | 'investment'
  | 'banking'
  | 'tax'
  | 'medical'
  | 'legal'
  | 'other';
export type DocumentMimeType =
  'application/pdf' | 'image/jpeg' | 'image/png' | 'image/heic' | 'image/heif';
export type DocumentVersionStatus = 'pending' | 'available' | 'rejected';

export interface Database {
  public: {
    Tables: {
      user_profiles: {
        Row: { id: string; display_name: string; created_at: string; updated_at: string };
        Insert: NoWrites;
        Update: { display_name?: string };
        Relationships: [];
      };
      families: {
        Row: {
          id: string;
          name: string;
          base_currency: string;
          created_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [];
      };
      family_members: {
        Row: {
          id: string;
          family_id: string;
          display_name: string;
          relationship: string | null;
          linked_user_id: string | null;
          /** When a login was linked to this person. */
          linked_at: string | null;
          /** Linked after the person existed without a login: owner access needs per-record confirmation. */
          owner_access_pending: boolean;
          created_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [Rel<'family_members_family_id_fkey', ['family_id'], 'families', ['id']>];
      };
      documents: {
        Row: {
          id: string;
          family_id: string;
          title: string;
          category: DocumentCategory;
          privacy: RecordPrivacy;
          managed_by_member_id: string;
          current_version_id: string | null;
          created_by_user_id: string | null;
          created_at: string;
          updated_at: string;
          /** Archived documents are visible only to their manager and confirmed owners. */
          archived_at: string | null;
          archived_by_user_id: string | null;
          description: string | null;
          tags: string[];
          /** Document-level expiry. Not the current version's effective_to. */
          expires_on: string | null;
          renewal_on: string | null;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [Rel<'documents_family_id_fkey', ['family_id'], 'families', ['id']>];
      };
      document_owners: {
        Row: {
          id: string;
          document_id: string;
          family_id: string;
          member_id: string;
          created_at: string;
          /** Clients only see current owners. Ended rows stay in the table as history. */
          ended_at: string | null;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [
          Rel<
            'document_owners_document_id_family_id_fkey',
            ['document_id', 'family_id'],
            'documents',
            ['id', 'family_id']
          >,
        ];
      };
      document_versions: {
        /** Clients never see object paths or upload deadlines. */
        Row: {
          id: string;
          document_id: string;
          family_id: string;
          version_number: number;
          status: DocumentVersionStatus;
          mime_type: DocumentMimeType | null;
          size_bytes: number | null;
          sha256: string | null;
          original_filename: string | null;
          version_label: string | null;
          effective_from: string | null;
          effective_to: string | null;
          make_current: boolean;
          rejection_reason: string | null;
          uploaded_by_user_id: string | null;
          created_at: string;
          completed_at: string | null;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [
          Rel<
            'document_versions_document_id_family_id_fkey',
            ['document_id', 'family_id'],
            'documents',
            ['id', 'family_id']
          >,
        ];
      };
      owner_access_confirmations: {
        Row: {
          family_id: string;
          record_type: string;
          record_id: string;
          member_id: string;
          linked_user_id: string;
          confirmed_by_user_id: string | null;
          created_at: string;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [
          Rel<'owner_access_confirmations_family_id_fkey', ['family_id'], 'families', ['id']>,
          Rel<
            'owner_access_confirmations_member_id_family_id_fkey',
            ['member_id', 'family_id'],
            'family_members',
            ['id', 'family_id']
          >,
        ];
      };
      permissions: {
        Row: { key: string; category: PermissionCategory; description: string };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [];
      };
      roles: {
        Row: {
          id: string;
          family_id: string | null;
          kind: RoleKind;
          name: string;
          description: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [Rel<'roles_family_id_fkey', ['family_id'], 'families', ['id']>];
      };
      role_permissions: {
        Row: { role_id: string; permission_key: string };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [
          Rel<'role_permissions_role_id_fkey', ['role_id'], 'roles', ['id']>,
          Rel<'role_permissions_permission_key_fkey', ['permission_key'], 'permissions', ['key']>,
        ];
      };
      family_memberships: {
        Row: {
          id: string;
          family_id: string;
          user_id: string;
          member_id: string;
          role_id: string;
          status: MembershipStatus;
          joined_at: string;
          revoked_at: string | null;
          revoked_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [
          Rel<'family_memberships_family_id_fkey', ['family_id'], 'families', ['id']>,
          Rel<
            'family_memberships_member_id_family_id_fkey',
            ['member_id', 'family_id'],
            'family_members',
            ['id', 'family_id']
          >,
          Rel<'family_memberships_role_id_fkey', ['role_id'], 'roles', ['id']>,
        ];
      };
      family_invitations: {
        Row: {
          id: string;
          family_id: string;
          email: string;
          role_id: string;
          member_id: string | null;
          new_member_display_name: string | null;
          new_member_relationship: string | null;
          invited_by_user_id: string | null;
          expires_at: string;
          accepted_at: string | null;
          accepted_by_user_id: string | null;
          revoked_at: string | null;
          revoked_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [
          Rel<'family_invitations_family_id_fkey', ['family_id'], 'families', ['id']>,
          Rel<'family_invitations_role_id_fkey', ['role_id'], 'roles', ['id']>,
          Rel<
            'family_invitations_member_id_family_id_fkey',
            ['member_id', 'family_id'],
            'family_members',
            ['id', 'family_id']
          >,
        ];
      };
      record_access_grants: {
        Row: {
          id: string;
          family_id: string;
          record_type: string;
          record_id: string;
          grantee_member_id: string;
          access_level: 'view' | 'edit';
          granted_by_user_id: string | null;
          created_at: string;
          revoked_at: string | null;
          revoked_by_user_id: string | null;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [];
      };
      audit_logs: {
        Row: {
          id: number;
          family_id: string | null;
          actor_user_id: string | null;
          action: string;
          target_type: string | null;
          target_id: string | null;
          metadata: Json;
          created_at: string;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [];
      };
      family_reminder_settings: {
        Row: {
          family_id: string;
          timezone: string;
          due_soon_days: number;
          notice_hour: number;
          created_at: string;
          updated_at: string;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [];
      };
      family_reminder_notice_offsets: {
        Row: { family_id: string; offset_days: number };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [];
      };
      reminders: {
        Row: {
          id: string;
          family_id: string;
          title: string;
          description: string | null;
          kind: string;
          due_on: string;
          due_time: string | null;
          timezone: string;
          source_type: string | null;
          source_document_id: string | null;
          source_event: string | null;
          privacy: RecordPrivacy;
          managed_by_member_id: string;
          assigned_to_member_id: string | null;
          lifecycle: 'open' | 'completed' | 'dismissed' | 'cancelled';
          completed_at: string | null;
          completed_by_user_id: string | null;
          dismissed_at: string | null;
          dismissed_by_user_id: string | null;
          cancelled_at: string | null;
          cancel_reason: string | null;
          replaces_reminder_id: string | null;
          recurrence_rule: string | null;
          created_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [];
      };
      reminder_owners: {
        Row: {
          id: string;
          reminder_id: string;
          family_id: string;
          member_id: string;
          created_at: string;
          ended_at: string | null;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [];
      };
      reminder_notice_offsets: {
        Row: { reminder_id: string; family_id: string; offset_days: number };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [];
      };
      notifications: {
        Row: {
          id: string;
          family_id: string;
          reminder_id: string;
          recipient_user_id: string;
          recipient_member_id: string;
          channel: 'in_app';
          offset_days: number;
          occurrence_on: string;
          status: 'pending' | 'delivered' | 'failed' | 'cancelled';
          deliver_after: string;
          delivered_at: string | null;
          attempt_count: number;
          last_error_code: string | null;
          read_at: string | null;
          created_at: string;
        };
        Insert: NoWrites;
        Update: NoWrites;
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: {
      create_family: {
        Args: { p_name: string; p_display_name: string; p_relationship?: string | null };
        Returns: string;
      };
      update_family: {
        Args: { p_family_id: string; p_name: string; p_base_currency: string };
        Returns: undefined;
      };
      add_family_member: {
        Args: { p_family_id: string; p_display_name: string; p_relationship?: string | null };
        Returns: string;
      };
      update_family_member: {
        Args: { p_member_id: string; p_display_name: string; p_relationship?: string | null };
        Returns: undefined;
      };
      create_invitation: {
        Args: {
          p_family_id: string;
          p_email: string;
          p_role_id: string;
          p_member_id?: string | null;
          p_display_name?: string | null;
          p_relationship?: string | null;
          p_valid_days?: number;
        };
        Returns: { invitation_id: string; invite_token: string; invite_expires_at: string }[];
      };
      revoke_invitation: { Args: { p_invitation_id: string }; Returns: undefined };
      confirm_owner_access: {
        Args: { p_record_type: string; p_record_id: string; p_member_id: string };
        Returns: undefined;
      };
      create_document: {
        Args: {
          p_family_id: string;
          p_title: string;
          p_category: DocumentCategory;
          p_privacy?: RecordPrivacy;
          p_owner_member_ids?: string[] | null;
        };
        Returns: string;
      };
      update_document: {
        Args: { p_document_id: string; p_title: string; p_category: DocumentCategory };
        Returns: undefined;
      };
      set_document_metadata: {
        Args: {
          p_document_id: string;
          p_description?: string | null;
          p_tags?: string[];
          p_expires_on?: string | null;
          p_renewal_on?: string | null;
        };
        Returns: undefined;
      };
      set_document_privacy: {
        Args: { p_document_id: string; p_privacy: RecordPrivacy };
        Returns: undefined;
      };
      set_current_document_version: {
        Args: { p_document_id: string; p_version_id: string };
        Returns: undefined;
      };
      archive_document: { Args: { p_document_id: string }; Returns: undefined };
      grant_record_access: {
        Args: {
          p_record_type: string;
          p_record_id: string;
          p_grantee_member_id: string;
          p_access_level?: 'view' | 'edit';
        };
        Returns: string;
      };
      revoke_record_access: { Args: { p_grant_id: string }; Returns: undefined };
      set_document_owners: {
        Args: { p_document_id: string; p_owner_member_ids: string[] };
        Returns: undefined;
      };
      set_document_manager: {
        Args: { p_document_id: string; p_member_id: string };
        Returns: undefined;
      };
      /** Uploads and downloads go through the document-upload / document-url Edge Functions. */
      get_invitation: {
        Args: { p_token: string };
        Returns: {
          family_name: string;
          role_name: string;
          invited_by_name: string;
          expires_at: string;
          status: 'pending' | 'accepted' | 'revoked' | 'expired';
          email_matches: boolean;
        }[];
      };
      accept_invitation: { Args: { p_token: string }; Returns: string };
      change_member_role: {
        Args: { p_membership_id: string; p_role_id: string };
        Returns: undefined;
      };
      revoke_membership: { Args: { p_membership_id: string }; Returns: undefined };
      leave_family: { Args: { p_family_id: string }; Returns: undefined };
      create_custom_role: {
        Args: {
          p_family_id: string;
          p_name: string;
          p_permissions: string[];
          p_description?: string | null;
        };
        Returns: string;
      };
      update_custom_role: {
        Args: {
          p_role_id: string;
          p_name: string;
          p_permissions: string[];
          p_description?: string | null;
        };
        Returns: undefined;
      };
      get_my_permissions: { Args: { p_family_id: string }; Returns: string[] };
      create_reminder: {
        Args: {
          p_family_id: string;
          p_title: string;
          p_kind: string;
          p_due_on: string;
          p_description?: string | null;
          p_due_time?: string | null;
          p_timezone?: string | null;
          p_privacy?: RecordPrivacy;
          p_owner_member_ids?: string[] | null;
          p_assigned_to_member_id?: string | null;
          p_notice_offsets?: number[] | null;
        };
        Returns: string;
      };
      update_reminder: {
        Args: {
          p_reminder_id: string;
          p_title: string;
          p_kind: string;
          p_description?: string | null;
          p_due_time?: string | null;
          p_timezone?: string | null;
          p_assigned_to_member_id?: string | null;
          p_notice_offsets?: number[] | null;
        };
        Returns: undefined;
      };
      reschedule_reminder: {
        Args: { p_reminder_id: string; p_due_on: string };
        Returns: undefined;
      };
      complete_reminder: { Args: { p_reminder_id: string }; Returns: undefined };
      dismiss_reminder: { Args: { p_reminder_id: string }; Returns: undefined };
      reopen_reminder: { Args: { p_reminder_id: string }; Returns: undefined };
      cancel_reminder: { Args: { p_reminder_id: string }; Returns: undefined };
      set_reminder_privacy: {
        Args: { p_reminder_id: string; p_privacy: RecordPrivacy };
        Returns: undefined;
      };
      set_reminder_owners: {
        Args: { p_reminder_id: string; p_owner_member_ids: string[] };
        Returns: undefined;
      };
      set_reminder_manager: {
        Args: { p_reminder_id: string; p_member_id: string };
        Returns: undefined;
      };
      update_family_reminder_settings: {
        Args: {
          p_family_id: string;
          p_timezone: string;
          p_due_soon_days: number;
          p_notice_hour: number;
          p_notice_offsets: number[];
        };
        Returns: undefined;
      };
      mark_notification_read: {
        Args: { p_notification_id: string };
        Returns: undefined;
      };
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
}
