import type { InvestmentEventType, InvestmentEvent, InvestmentPosting } from './investments';
/**
 * Supabase database type map for the tables and RPCs clients can use.
 *
 * Hand-maintained to match backend/supabase/migrations. Update alongside migrations using the explicit development target.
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

type ReadTable<T> = {
  Row: { id: string } & T;
  Insert: NoWrites;
  Update: NoWrites;
  Relationships: [];
};
type InFamily = { family_id: string };
type InAccount = InFamily & { account_id: string };
type Shares = InAccount & {
  member_id: string;
  share_text: string;
  effective_from: string;
  effective_to: string | null;
};

type LedgerPage = { revision: string | null; next: string | null; events: InvestmentEvent[] };
type EquitySnapshot = {
  ledger: LedgerPage | null;
  people: Pick<Database['public']['Tables']['family_members']['Row'], 'id' | 'display_name'>[];
  listings: Pick<
    Database['public']['Tables']['indian_listings']['Row'],
    'id' | 'family_id' | 'instrument_id' | 'isin' | 'nse' | 'bse' | 'valid_from' | 'valid_to'
  >[];
  names: Pick<
    Database['public']['Tables']['instruments']['Row'],
    'id' | 'name' | 'instrument_kind'
  >[];
  positions: Pick<
    Database['public']['Tables']['investment_holdings']['Row'],
    'id' | 'instrument_id'
  >[];
  quotes: Pick<
    Database['public']['Tables']['market_prices']['Row'],
    'instrument_id' | 'price_date' | 'price_text'
  >[];
  valuations: Pick<
    Database['public']['Tables']['account_valuations']['Row'],
    'holding_id' | 'valued_on' | 'price_text' | 'source' | 'recorded_at'
  >[];
  owners: Pick<
    Database['public']['Tables']['investment_account_owners']['Row'],
    'member_id' | 'share_text'
  >[];
  benefits: Pick<
    Database['public']['Tables']['investment_holding_owners']['Row'],
    'holding_id' | 'member_id' | 'share_text'
  >[];
  grants: Pick<
    Database['public']['Tables']['record_access_grants']['Row'],
    'id' | 'grantee_member_id' | 'access_level'
  >[];
  accounts: Pick<
    Database['public']['Tables']['investment_accounts']['Row'],
    'id' | 'name' | 'privacy' | 'opened_on' | 'managed_by_member_id'
  >[];
};
export interface Database {
  public: {
    Tables: {
      institutions: ReadTable<
        InFamily & { name: string; kind: string; archived_at: string | null }
      >;
      indian_listings: ReadTable<
        InFamily & {
          instrument_id: string;
          isin: string;
          nse: string | null;
          bse: string | null;
          valid_from: string;
          valid_to: string | null;
        }
      >;
      instruments: ReadTable<{
        family_id: string | null;
        name: string;
        asset_class: string;
        instrument_kind: string;
        trading_currency: string;
        status: string;
        successor_instrument_id: string | null;
      }>;
      instrument_identifiers: ReadTable<{
        instrument_id: string;
        scheme: string;
        value: string;
        valid_from: string;
        valid_to: string | null;
      }>;
      instrument_listings: ReadTable<{
        instrument_id: string;
        exchange: string;
        symbol: string;
        listed_on: string;
        delisted_on: string | null;
      }>;
      investment_accounts: ReadTable<
        InFamily & {
          managed_by_member_id: string;
          institution_id: string | null;
          privacy: RecordPrivacy;
          account_kind: string;
          account_currency: string;
          name: string;
          external_ref_hint: string | null;
          opened_on: string;
          archived_at: string | null;
        }
      >;
      investment_account_owners: ReadTable<Shares>;
      investment_account_holders: ReadTable<
        InAccount & { name: string; member_id: string | null; ended_at: string | null }
      >;
      investment_holdings: ReadTable<InAccount & { instrument_id: string; opened_on: string }>;
      investment_holding_owners: ReadTable<Shares & { holding_id: string }>;
      investment_events: ReadTable<
        InAccount & {
          event_type: InvestmentEventType;
          trade_date: string;
          settlement_date: string | null;
          currency: string;
          source: string;
          external_reference: string | null;
          original_acquired_on: string | null;
          cost_status: string | null;
          evidence_note: string | null;
          notes: string | null;
          created_at: string;
          reverses_event_id: string | null;
          replaces_event_id: string | null;
        }
      >;
      investment_event_lines: ReadTable<
        InAccount & {
          event_id: string;
          line_no: number;
          line_kind: string;
          holding_id: string | null;
          currency: string;
          original_acquired_on: string | null;
        }
      >;
      investment_event_charges: ReadTable<
        InAccount & {
          event_id: string;
          kind: string;
          currency: string;
          included_in_performance_cost: boolean;
        }
      >;
      account_valuations: ReadTable<
        InAccount & {
          holding_id: string | null;
          valued_on: string;
          currency: string;
          total_text: string;
          price_text: string | null;
          source: string;
          quality: string;
          recorded_at: string;
        }
      >;
      market_prices: ReadTable<
        InFamily & {
          instrument_id: string;
          price_date: string;
          price_text: string;
          currency: string;
          source: string;
        }
      >;
      fx_rates: ReadTable<
        InFamily & {
          base_currency: string;
          quote_currency: string;
          rate_date: string;
          quote_per_base: string;
          source: string;
        }
      >;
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
      save_indian_listing: {
        Args: {
          p_family: string;
          p_name: string;
          p_kind: string;
          p_isin: string;
          p_from: string;
          p_nse?: string;
          p_bse?: string;
          p_instrument?: string;
        };
        Returns: string;
      };
      create_investment_account: {
        Args: {
          p_family_id: string;
          p_name: string;
          p_kind: string;
          p_currency: string;
          p_opened_on: string;
          p_owner?: string;
          p_shares?: { member: string; share: string }[];
          p_institution?: string;
        };
        Returns: string;
      };
      manage_investment_account: {
        Args: {
          p_account: string;
          p_name?: string;
          p_manager?: string;
          p_privacy?: RecordPrivacy;
          p_archive?: boolean;
        };
        Returns: undefined;
      };
      create_institution: {
        Args: { p_family_id: string; p_name: string; p_kind: string };
        Returns: string;
      };
      set_investment_owners: {
        Args: {
          p_account: string;
          p_shares: { member: string; share: string }[];
          p_holding?: string;
        };
        Returns: undefined;
      };
      set_investment_holders: {
        Args: { p_account: string; p_holders: { name: string; member?: string }[] };
        Returns: undefined;
      };
      post_investment_event: {
        Args: {
          p_account: string;
          p_key: string;
          p_event: InvestmentPosting;
          p_correct?: string;
        };
        Returns: string;
      };
      investment_page: {
        Args: { p_account: string; p_after?: string; p_revision?: string; p_limit?: number };
        Returns: LedgerPage;
      };
      equity_snapshot: { Args: { p_family: string; p_account?: string }; Returns: EquitySnapshot };
      investment_ledger: {
        Args: { p_account: string };
        Returns: InvestmentEvent[];
      };
      transfer_investment: {
        Args: {
          p_from: string;
          p_to: string;
          p_key: string;
          p_instrument: string;
          p_date: string;
          p_quantity: string;
        };
        Returns: string;
      };
      reverse_investment_transfer: {
        Args: { p_from: string; p_to: string; p_out: string; p_key: string };
        Returns: string;
      };
      add_family_quote: {
        Args: {
          p_family: string;
          p_date: string;
          p_value: string;
          p_instrument?: string;
          p_base?: string;
          p_quote?: string;
        };
        Returns: string;
      };
      value_investment_account: {
        Args: {
          p_account: string;
          p_date: string;
          p_total: string;
          p_source: 'statement' | 'manual_override';
          p_holding?: string;
          p_price?: string;
          p_estimated?: boolean;
        };
        Returns: string;
      };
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
