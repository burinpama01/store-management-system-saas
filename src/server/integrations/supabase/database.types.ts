export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export interface Database {
  public: {

    Tables: {
      ai_assistant_proposals: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          session_id: string;
          tool: string;
          args: Json;
          draft_fingerprint: string;
          created_at: string;
          expires_at: string;
          consumed_at: string | null;
        };
        Insert: {
          id: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          session_id: string;
          tool: string;
          args: Json;
          draft_fingerprint: string;
          created_at?: string;
          expires_at: string;
          consumed_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          user_id?: string;
          session_id?: string;
          tool?: string;
          args?: Json;
          draft_fingerprint?: string;
          created_at?: string;
          expires_at?: string;
          consumed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ai_assistant_proposals_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ];
      };
      ai_assistant_sessions: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          device_id: string;
          session_id: string;
          bound_cart_id: string | null;
          last_cart_version: number;
          created_at: string;
          expires_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          device_id: string;
          session_id: string;
          bound_cart_id?: string | null;
          last_cart_version?: number;
          created_at?: string;
          expires_at: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          user_id?: string;
          device_id?: string;
          session_id?: string;
          bound_cart_id?: string | null;
          last_cart_version?: number;
          created_at?: string;
          expires_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_assistant_sessions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_assistant_sessions_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ];
      };
      ai_assistant_actions: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          session_id: string;
          idempotency_key: string;
          tool: string;
          fingerprint: string;
          status: "pending" | "completed" | "failed";
          result: Json | null;
          created_at: string;
          expires_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          session_id: string;
          idempotency_key: string;
          tool: string;
          fingerprint: string;
          status?: "pending" | "completed" | "failed";
          result?: Json | null;
          created_at?: string;
          expires_at: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          user_id?: string;
          session_id?: string;
          idempotency_key?: string;
          tool?: string;
          fingerprint?: string;
          status?: "pending" | "completed" | "failed";
          result?: Json | null;
          created_at?: string;
          expires_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_assistant_actions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_assistant_actions_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ];
      };
        ai_credit_balances: {
          Row: {
            organization_id: string;
            tokens_remaining: number;
            tokens_purchased: number;
            updated_at: string;
          };
          Insert: {
            organization_id: string;
            tokens_remaining?: number;
            tokens_purchased?: number;
            updated_at?: string;
          };
          Update: {
            organization_id?: string;
            tokens_remaining?: number;
            tokens_purchased?: number;
            updated_at?: string;
          };
        Relationships: [];
        };
        ai_credit_packs: {
          Row: {
            id: string;
            name: string;
            tokens: number;
            price_thb: number;
            sort_order: number;
            is_active: boolean;
          };
          Insert: {
            id: string;
            name: string;
            tokens: number;
            price_thb: number;
            sort_order?: number;
            is_active?: boolean;
          };
          Update: {
            id?: string;
            name?: string;
            tokens?: number;
            price_thb?: number;
            sort_order?: number;
            is_active?: boolean;
          };
        Relationships: [];
        };
        ai_credit_topups: {
          Row: {
            id: string;
            organization_id: string;
            pack_id: string;
            tokens: number;
            amount_expected: number;
            verified_amount: number | null;
            slip_ref: string | null;
            slip2go_raw: Json | null;
            status: "verified" | "rejected" | "duplicate";
            reason: string | null;
            submitted_by: string | null;
            created_at: string;
          };
          Insert: {
            id?: string;
            organization_id: string;
            pack_id: string;
            tokens: number;
            amount_expected: number;
            verified_amount?: number | null;
            slip_ref?: string | null;
            slip2go_raw?: Json | null;
            status: "verified" | "rejected" | "duplicate";
            reason?: string | null;
            submitted_by?: string | null;
            created_at?: string;
          };
          Update: {
            id?: string;
            organization_id?: string;
            pack_id?: string;
            tokens?: number;
            amount_expected?: number;
            verified_amount?: number | null;
            slip_ref?: string | null;
            slip2go_raw?: Json | null;
            status?: "verified" | "rejected" | "duplicate";
            reason?: string | null;
            submitted_by?: string | null;
            created_at?: string;
          };
        Relationships: [];
        };
        ai_quota_reservations: {
          Row: {
            id: string;
            organization_id: string;
            request_id: string;
            feature: string;
            tokens_reserved: number;
            status: "reserved" | "settled" | "reconcile";
            source: "monthly" | "credit";
            created_at: string;
          };
          Insert: {
            id?: string;
            organization_id: string;
            request_id: string;
            feature: string;
            tokens_reserved: number;
            status?: "reserved" | "settled" | "reconcile";
            source?: "monthly" | "credit";
            created_at?: string;
          };
          Update: {
            id?: string;
            organization_id?: string;
            request_id?: string;
            feature?: string;
            tokens_reserved?: number;
            status?: "reserved" | "settled" | "reconcile";
            source?: "monthly" | "credit";
            created_at?: string;
          };
        Relationships: [];
        };
        ai_usage_logs: {
          Row: {
            id: string;
            organization_id: string;
            store_id: string | null;
            user_id: string | null;
            feature: string;
            model: string;
            tokens: number;
            cost_thb: number;
            status: "ok" | "error" | "timeout" | "denied";
            request_hash: string;
            created_at: string;
          };
          Insert: {
            id?: string;
            organization_id: string;
            store_id?: string | null;
            user_id?: string | null;
            feature: string;
            model: string;
            tokens?: number;
            cost_thb?: number;
            status: "ok" | "error" | "timeout" | "denied";
            request_hash: string;
            created_at?: string;
          };
          Update: {
            id?: string;
            organization_id?: string;
            store_id?: string | null;
            user_id?: string | null;
            feature?: string;
            model?: string;
            tokens?: number;
            cost_thb?: number;
            status?: "ok" | "error" | "timeout" | "denied";
            request_hash?: string;
            created_at?: string;
          };
        Relationships: [];
        };
        device_profiles: {
          Row: {
            id: string;
            platform: "windows" | "android" | "ios" | "other";
            printer_model: string;
            channel: string;
            success_count: number;
            updated_at: string;
          };
          Insert: {
            id?: string;
            platform: "windows" | "android" | "ios" | "other";
            printer_model: string;
            channel: string;
            success_count?: number;
            updated_at?: string;
          };
          Update: {
            id?: string;
            platform?: "windows" | "android" | "ios" | "other";
            printer_model?: string;
            channel?: string;
            success_count?: number;
            updated_at?: string;
          };
        Relationships: [];
        };
      api_keys: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          key_prefix: string;
          key_hash: string;
          scopes: string[];
          last_used_at: string | null;
          created_by: string | null;
          created_at: string;
          revoked_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          key_prefix: string;
          key_hash: string;
          scopes?: string[];
          last_used_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          revoked_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          key_prefix?: string;
          key_hash?: string;
          scopes?: string[];
          last_used_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          revoked_at?: string | null;
        };
        Relationships: [];
      };

      payment_provider_configs: {
        Row: {
          id: string
          organization_id: string
          store_id: string
          provider_key: string
          mode: string
          environment: string
          display_name: string | null
          is_enabled: boolean
          is_default: boolean
          disabled_at: string | null
          credentials_encrypted: string | null
          encryption_key_version: number
          public_config: Json
          created_by: string | null
          updated_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          organization_id: string
          store_id: string
          provider_key: string
          mode: string
          environment?: string
          display_name?: string | null
          is_enabled?: boolean
          is_default?: boolean
          disabled_at?: string | null
          credentials_encrypted?: string | null
          encryption_key_version?: number
          public_config?: Json
          created_by?: string | null
          updated_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          organization_id?: string
          store_id?: string
          provider_key?: string
          mode?: string
          environment?: string
          display_name?: string | null
          is_enabled?: boolean
          is_default?: boolean
          disabled_at?: string | null
          credentials_encrypted?: string | null
          encryption_key_version?: number
          public_config?: Json
          created_by?: string | null
          updated_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      gateway_payments: {
        Row: {
          id: string
          organization_id: string
          store_id: string
          order_id: string | null
          music_request_id: string | null
          prepaid_pass_purchase_id: string | null
          online_order_id: string | null
          ad_order_id: string | null
          provider_config_id: string
          provider_key: string
          mode: string
          amount: number
          currency: string
          status: string
          storeos_reference: string
          provider_payment_id: string | null
          injected_emv_payload: string | null
          verification_source: string | null
          confirmed_by: string | null
          confirmed_at: string | null
          confirm_reason: string | null
          pos_payment_id: string | null
          failure_code: string | null
          failure_message: string | null
          metadata: Json
          paid_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          organization_id: string
          store_id: string
          order_id?: string | null
          music_request_id?: string | null
          prepaid_pass_purchase_id?: string | null
          online_order_id?: string | null
          ad_order_id?: string | null
          provider_config_id: string
          provider_key: string
          mode: string
          amount: number
          currency?: string
          status?: string
          storeos_reference: string
          provider_payment_id?: string | null
          injected_emv_payload?: string | null
          verification_source?: string | null
          confirmed_by?: string | null
          confirmed_at?: string | null
          confirm_reason?: string | null
          pos_payment_id?: string | null
          failure_code?: string | null
          failure_message?: string | null
          metadata?: Json
          paid_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          organization_id?: string
          store_id?: string
          order_id?: string | null
          music_request_id?: string | null
          prepaid_pass_purchase_id?: string | null
          online_order_id?: string | null
          ad_order_id?: string | null
          provider_config_id?: string
          provider_key?: string
          mode?: string
          amount?: number
          currency?: string
          status?: string
          storeos_reference?: string
          provider_payment_id?: string | null
          injected_emv_payload?: string | null
          verification_source?: string | null
          confirmed_by?: string | null
          confirmed_at?: string | null
          confirm_reason?: string | null
          pos_payment_id?: string | null
          failure_code?: string | null
          failure_message?: string | null
          metadata?: Json
          paid_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      gateway_payment_attempts: {
        Row: {
          id: string
          gateway_payment_id: string
          organization_id: string
          store_id: string
          attempt_number: number
          status: string
          injected_emv_payload: string | null
          provider_payment_id: string | null
          metadata: Json
          created_at: string
        }
        Insert: {
          id?: string
          gateway_payment_id: string
          organization_id: string
          store_id: string
          attempt_number: number
          status?: string
          injected_emv_payload?: string | null
          provider_payment_id?: string | null
          metadata?: Json
          created_at?: string
        }
        Update: {
          id?: string
          gateway_payment_id?: string
          organization_id?: string
          store_id?: string
          attempt_number?: number
          status?: string
          injected_emv_payload?: string | null
          provider_payment_id?: string | null
          metadata?: Json
          created_at?: string
        }
        Relationships: []
      }

      gateway_payment_webhook_events: {
        Row: {
          id: string
          organization_id: string | null
          store_id: string | null
          provider_key: string
          provider_event_id: string
          event_type: string | null
          processing_status: string
          gateway_payment_id: string | null
          amount_major: number | null
          payload_redacted: Json
          failure_message: string | null
          created_at: string
          processed_at: string | null
        }
        Insert: {
          id?: string
          organization_id?: string | null
          store_id?: string | null
          provider_key: string
          provider_event_id: string
          event_type?: string | null
          processing_status?: string
          gateway_payment_id?: string | null
          amount_major?: number | null
          payload_redacted?: Json
          failure_message?: string | null
          created_at?: string
          processed_at?: string | null
        }
        Update: {
          id?: string
          organization_id?: string | null
          store_id?: string | null
          provider_key?: string
          provider_event_id?: string
          event_type?: string | null
          processing_status?: string
          gateway_payment_id?: string | null
          amount_major?: number | null
          payload_redacted?: Json
          failure_message?: string | null
          created_at?: string
          processed_at?: string | null
        }
        Relationships: []
      }
      connect_channel_links: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          channel: string;
          external_merchant_id: string;
          status: "active" | "paused" | "disconnected";
          webhook_secret: string;
          jdc_functions_base_url: string | null;
          auto_accept: boolean;
          commission_rate: number;
          config: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          channel?: string;
          external_merchant_id: string;
          status?: "active" | "paused" | "disconnected";
          webhook_secret: string;
          jdc_functions_base_url?: string | null;
          auto_accept?: boolean;
          commission_rate?: number;
          config?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          channel?: string;
          external_merchant_id?: string;
          status?: "active" | "paused" | "disconnected";
          webhook_secret?: string;
          jdc_functions_base_url?: string | null;
          auto_accept?: boolean;
          commission_rate?: number;
          config?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      connect_menu_map: {
        Row: {
          id: string;
          link_id: string;
          product_id: string;
          external_item_id: string | null;
          sync_hash: string | null;
          last_synced_at: string | null;
          last_error: string | null;
        };
        Insert: {
          id?: string;
          link_id: string;
          product_id: string;
          external_item_id?: string | null;
          sync_hash?: string | null;
          last_synced_at?: string | null;
          last_error?: string | null;
        };
        Update: {
          id?: string;
          link_id?: string;
          product_id?: string;
          external_item_id?: string | null;
          sync_hash?: string | null;
          last_synced_at?: string | null;
          last_error?: string | null;
        };
        Relationships: [];
      };
      connect_orders: {
        Row: {
          id: string;
          organization_id: string;
          link_id: string;
          external_order_id: string;
          internal_order_id: string | null;
          channel: string;
          fulfillment_status:
            | "received"
            | "accepted"
            | "preparing"
            | "ready"
            | "completed"
            | "cancelled";
          last_status_origin: string | null;
          raw_payload: Json;
          received_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          link_id: string;
          external_order_id: string;
          internal_order_id?: string | null;
          channel?: string;
          fulfillment_status?:
            | "received"
            | "accepted"
            | "preparing"
            | "ready"
            | "completed"
            | "cancelled";
          last_status_origin?: string | null;
          raw_payload: Json;
          received_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          link_id?: string;
          external_order_id?: string;
          internal_order_id?: string | null;
          channel?: string;
          fulfillment_status?:
            | "received"
            | "accepted"
            | "preparing"
            | "ready"
            | "completed"
            | "cancelled";
          last_status_origin?: string | null;
          raw_payload?: Json;
          received_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      connect_events: {
        Row: {
          id: string;
          link_id: string;
          direction: "outbound" | "inbound";
          topic: string;
          payload: Json;
          status: "pending" | "sent" | "failed" | "dead";
          attempts: number;
          next_retry_at: string | null;
          last_error: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          link_id: string;
          direction: "outbound" | "inbound";
          topic: string;
          payload: Json;
          status?: "pending" | "sent" | "failed" | "dead";
          attempts?: number;
          next_retry_at?: string | null;
          last_error?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          link_id?: string;
          direction?: "outbound" | "inbound";
          topic?: string;
          payload?: Json;
          status?: "pending" | "sent" | "failed" | "dead";
          attempts?: number;
          next_retry_at?: string | null;
          last_error?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      platform_billing_orders: {
        Row: import("@/modules/billing/beam-billing-types").PlatformBillingOrder;
        Insert: Omit<import("@/modules/billing/beam-billing-types").PlatformBillingOrder, "created_at" | "paid_at" | "new_expiry"> & { created_at?: string; paid_at?: string | null; new_expiry?: string | null };
        Update: Partial<import("@/modules/billing/beam-billing-types").PlatformBillingOrder>;
        Relationships: [];
      };
      platform_settings: {
        Row: {
          id: string;
          billing_provider: "promptpay" | "stripe" | "beam";
          beam_environment: "test" | "live";
          beam_credentials_encrypted: string | null;
          beam_fallback_enabled: boolean;
          beam_fallback_account: string | null;
          promptpay_id: string | null;
          promptpay_name: string | null;
          promptpay_static_payload: string | null;
          enterprise_from_email: string | null;
          logo_url: string | null;
          jdc_functions_base_url: string | null;
          jdc_api_key: string | null;
          jdc_webhook_secret: string | null;
          free_trial_enabled: boolean;
          free_trial_starts_at: string | null;
          free_trial_ends_at: string | null;
          updated_by: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          billing_provider?: "promptpay" | "stripe" | "beam";
          beam_environment?: "test" | "live";
          beam_credentials_encrypted?: string | null;
          beam_fallback_enabled?: boolean;
          beam_fallback_account?: string | null;
          promptpay_id?: string | null;
          promptpay_name?: string | null;
          promptpay_static_payload?: string | null;
          enterprise_from_email?: string | null;
          logo_url?: string | null;
          jdc_functions_base_url?: string | null;
          jdc_api_key?: string | null;
          jdc_webhook_secret?: string | null;
          free_trial_enabled?: boolean;
          free_trial_starts_at?: string | null;
          free_trial_ends_at?: string | null;
          updated_by?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          billing_provider?: "promptpay" | "stripe" | "beam";
          beam_environment?: "test" | "live";
          beam_credentials_encrypted?: string | null;
          beam_fallback_enabled?: boolean;
          beam_fallback_account?: string | null;
          promptpay_id?: string | null;
          promptpay_name?: string | null;
          promptpay_static_payload?: string | null;
          enterprise_from_email?: string | null;
          logo_url?: string | null;
          jdc_functions_base_url?: string | null;
          jdc_api_key?: string | null;
          jdc_webhook_secret?: string | null;
          free_trial_enabled?: boolean;
          free_trial_starts_at?: string | null;
          free_trial_ends_at?: string | null;
          updated_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      enterprise_requests: {
        Row: {
          id: string;
          company_name: string;
          contact_name: string;
          email: string;
          phone: string | null;
          branch_count: number | null;
          message: string | null;
          organization_id: string | null;
          status: "new" | "contacted" | "closed";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          company_name: string;
          contact_name: string;
          email: string;
          phone?: string | null;
          branch_count?: number | null;
          message?: string | null;
          organization_id?: string | null;
          status?: "new" | "contacted" | "closed";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          company_name?: string;
          contact_name?: string;
          email?: string;
          phone?: string | null;
          branch_count?: number | null;
          message?: string | null;
          organization_id?: string | null;
          status?: "new" | "contacted" | "closed";
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      payment_submissions: {
        Row: {
          id: string;
          organization_id: string;
          plan: "starter" | "standard" | "premium" | "business";
          duration: "30d" | "1y";
          amount_expected: number;
          verified_amount: number | null;
          slip_ref: string | null;
          slip_image_path: string | null;
          slip2go_raw: Json | null;
          status: "pending" | "verified" | "rejected" | "duplicate";
          reason: string | null;
          submitted_by: string | null;
          discount_code_id: string | null;
          discount_amount: number;
          business_seats: number | null;
          business_stores: number | null;
          business_features: Json;
          created_at: string;
          verified_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          plan: "starter" | "standard" | "premium" | "business";
          duration: "30d" | "1y";
          amount_expected: number;
          verified_amount?: number | null;
          slip_ref?: string | null;
          slip_image_path?: string | null;
          slip2go_raw?: Json | null;
          status?: "pending" | "verified" | "rejected" | "duplicate";
          reason?: string | null;
          submitted_by?: string | null;
          discount_code_id?: string | null;
          discount_amount?: number;
          business_seats?: number | null;
          business_stores?: number | null;
          business_features?: Json;
          created_at?: string;
          verified_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          plan?: "starter" | "standard" | "premium" | "business";
          duration?: "30d" | "1y";
          amount_expected?: number;
          verified_amount?: number | null;
          slip_ref?: string | null;
          slip_image_path?: string | null;
          slip2go_raw?: Json | null;
          status?: "pending" | "verified" | "rejected" | "duplicate";
          reason?: string | null;
          submitted_by?: string | null;
          discount_code_id?: string | null;
          discount_amount?: number;
          business_seats?: number | null;
          business_stores?: number | null;
          business_features?: Json;
          created_at?: string;
          verified_at?: string | null;
        };
        Relationships: [];
      };
      billing_discount_codes: {
        Row: {
          id: string;
          code: string;
          normalized_code: string;
          description: string;
          discount_type: "percentage" | "fixed";
          discount_value: number;
          plan: "starter" | "standard" | "premium" | "business" | null;
          duration: "30d" | "1y" | null;
          min_amount: number;
          max_redemptions: number | null;
          max_redemptions_per_org: number | null;
          active: boolean;
          starts_at: string | null;
          ends_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          normalized_code: string;
          description: string;
          discount_type: "percentage" | "fixed";
          discount_value: number;
          plan?: "starter" | "standard" | "premium" | "business" | null;
          duration?: "30d" | "1y" | null;
          min_amount?: number;
          max_redemptions?: number | null;
          max_redemptions_per_org?: number | null;
          active?: boolean;
          starts_at?: string | null;
          ends_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          code?: string;
          normalized_code?: string;
          description?: string;
          discount_type?: "percentage" | "fixed";
          discount_value?: number;
          plan?: "starter" | "standard" | "premium" | "business" | null;
          duration?: "30d" | "1y" | null;
          min_amount?: number;
          max_redemptions?: number | null;
          max_redemptions_per_org?: number | null;
          active?: boolean;
          starts_at?: string | null;
          ends_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      billing_premium_trial_redemptions: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          promotion_code: string;
          plan: "premium" | "enterprise";
          duration: "30d";
          amount_expected: number;
          amount_charged: 0;
          redeemed_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          user_id: string;
          promotion_code?: string;
          plan: "premium" | "enterprise";
          duration: "30d";
          amount_expected: number;
          amount_charged?: 0;
          redeemed_at?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          user_id?: string;
          promotion_code?: string;
          plan?: "premium" | "enterprise";
          duration?: "30d";
          amount_expected?: number;
          amount_charged?: 0;
          redeemed_at?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      buffet_packages: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          name: string;
          price_per_guest: number;
          duration_minutes: number | null;
          active: boolean;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          name: string;
          price_per_guest: number;
          duration_minutes?: number | null;
          active?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          name?: string;
          price_per_guest?: number;
          duration_minutes?: number | null;
          active?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      billing_prices: {
        Row: {
          tier: "starter" | "standard" | "premium";
          duration: "30d" | "1y";
          amount: number;
          updated_at: string;
        };
        Insert: {
          tier: "starter" | "standard" | "premium";
          duration: "30d" | "1y";
          amount: number;
          updated_at?: string;
        };
        Update: {
          tier?: "starter" | "standard" | "premium";
          duration?: "30d" | "1y";
          amount?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      business_plan_prices: {
        Row: {
          component: string;
          duration: "30d" | "1y";
          amount: number;
          updated_at: string;
        };
        Insert: {
          component: string;
          duration: "30d" | "1y";
          amount: number;
          updated_at?: string;
        };
        Update: {
          component?: string;
          duration?: "30d" | "1y";
          amount?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      billing_promotions: {
        Row: {
          id: string;
          description: string;
          percent_off: number;
          active: boolean;
          plan: "starter" | "standard" | "premium" | "business" | null;
          starts_at: string | null;
          ends_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          description: string;
          percent_off: number;
          active?: boolean;
          plan?: "starter" | "standard" | "premium" | "business" | null;
          starts_at?: string | null;
          ends_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          description?: string;
          percent_off?: number;
          active?: boolean;
          plan?: "starter" | "standard" | "premium" | "business" | null;
          starts_at?: string | null;
          ends_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      plan_settings: {
        Row: {
          tier: "starter" | "standard" | "premium" | "business" | "enterprise";
          display_name: string;
          visible_on_landing: boolean;
          highlight: boolean;
          feature_lines: Json;
          sort_order: number;
          updated_at: string;
        };
        Insert: {
          tier: "starter" | "standard" | "premium" | "business" | "enterprise";
          display_name: string;
          visible_on_landing?: boolean;
          highlight?: boolean;
          feature_lines?: Json;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          tier?: "starter" | "standard" | "premium" | "business" | "enterprise";
          display_name?: string;
          visible_on_landing?: boolean;
          highlight?: boolean;
          feature_lines?: Json;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      organizations: {
        Row: {
          id: string;
          name: string;
          slug: string;
          owner_id: string;
          logo_url: string | null;
          suspended_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          owner_id: string;
          logo_url?: string | null;
          suspended_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          slug?: string;
          owner_id?: string;
          logo_url?: string | null;
          suspended_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          id: string;
          organization_id: string;
          plan: "free" | "starter" | "standard" | "premium" | "business" | "enterprise";
          status: "active" | "trialing" | "past_due" | "incomplete" | "incomplete_expired" | "unpaid" | "canceled" | "paused";
          stripe_subscription_id: string | null;
          stripe_price_id: string | null;
          current_period_start: string;
          current_period_end: string;
          cancel_at_period_end: boolean;
          trial_end: string | null;
          promo_trial_code: string | null;
          enterprise_limited: boolean;
          business_seats: number | null;
          business_stores: number | null;
          business_features: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          plan?: "free" | "starter" | "standard" | "premium" | "business" | "enterprise";
          status?: "active" | "trialing" | "past_due" | "incomplete" | "incomplete_expired" | "unpaid" | "canceled" | "paused";
          stripe_subscription_id?: string | null;
          stripe_price_id?: string | null;
          current_period_start?: string;
          current_period_end?: string;
          cancel_at_period_end?: boolean;
          trial_end?: string | null;
          promo_trial_code?: string | null;
          enterprise_limited?: boolean;
          business_seats?: number | null;
          business_stores?: number | null;
          business_features?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          plan?: "free" | "starter" | "standard" | "premium" | "business" | "enterprise";
          status?: "active" | "trialing" | "past_due" | "incomplete" | "incomplete_expired" | "unpaid" | "canceled" | "paused";
          stripe_subscription_id?: string | null;
          stripe_price_id?: string | null;
          current_period_start?: string;
          current_period_end?: string;
          cancel_at_period_end?: boolean;
          trial_end?: string | null;
          promo_trial_code?: string | null;
          enterprise_limited?: boolean;
          business_seats?: number | null;
          business_stores?: number | null;
          business_features?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      billing_customers: {
        Row: {
          id: string;
          organization_id: string;
          stripe_customer_id: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          stripe_customer_id: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          stripe_customer_id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      billing_events: {
        Row: {
          id: string;
          stripe_event_id: string;
          event_type: string;
          status: string;
          processing_started_at: string | null;
          processing_attempt_id: string | null;
          processed_at: string | null;
          failed_at: string | null;
          last_error: string | null;
        };
        Insert: {
          id?: string;
          stripe_event_id: string;
          event_type: string;
          status?: string;
          processing_started_at?: string | null;
          processing_attempt_id?: string | null;
          processed_at?: string | null;
          failed_at?: string | null;
          last_error?: string | null;
        };
        Update: {
          id?: string;
          stripe_event_id?: string;
          event_type?: string;
          status?: string;
          processing_started_at?: string | null;
          processing_attempt_id?: string | null;
          processed_at?: string | null;
          failed_at?: string | null;
          last_error?: string | null;
        };
        Relationships: [];
      };
      system_accounts: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          kind: "qr_order";
          display_name: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          kind: "qr_order";
          display_name: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          kind?: "qr_order";
          display_name?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      stores: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          slug: string;
          address: string | null;
          phone: string | null;
          logo_url: string | null;
          currency_code: string;
          timezone: string;
          locale: string;
          is_active: boolean;
          buffet_enabled: boolean;
          qr_ordering_enabled: boolean;
          unified_pos_enabled: boolean;
          kitchen_queue_enabled: boolean;
          voice_command_enabled: boolean;
          voice_ai_fallback_enabled: boolean;
          notification_voice_enabled: boolean;
          daily_summary_email_enabled: boolean;
          closing_time: string | null;
          report_day_start_hour: number;
          require_ticket_delete_reason: boolean;
          require_discount_reason: boolean;
          recipe_stock_mode: string;
          recipe_usage_started_at: string | null;
          recipe_usage_ended_at: string | null;
          dine_in_duration_minutes: number;
          theme_preset_id: string;
          theme_primary_color: string;
          theme_primary_strong_color: string;
          theme_primary_soft_color: string;
          theme_accent_color: string;
          qr_ordering_mode: "table_bound" | "session_printed";
          table_open_policy: "staff_only" | "customer_self";
          music_request_enabled: boolean;
          music_license_status: "not_requested" | "pending" | "approved" | "rejected" | "expired";
          music_license_approved_at: string | null;
          music_license_note: string | null;
          qr_service_buttons: Json;
          dine_in_no_expiry: boolean;
          table_open_auto_ticket: boolean;
          setup_profile: Json;
          print_hub_token_hash: string | null;
          print_hub_last_seen: string | null;
          print_hub_devices: Json | null;
          print_hub_devices_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          slug: string;
          address?: string | null;
          phone?: string | null;
          logo_url?: string | null;
          currency_code?: string;
          timezone?: string;
          locale?: string;
          is_active?: boolean;
          buffet_enabled?: boolean;
          qr_ordering_enabled?: boolean;
          unified_pos_enabled?: boolean;
          kitchen_queue_enabled?: boolean;
          voice_command_enabled?: boolean;
          voice_ai_fallback_enabled?: boolean;
          notification_voice_enabled?: boolean;
          daily_summary_email_enabled?: boolean;
          closing_time?: string | null;
          report_day_start_hour?: number;
          require_ticket_delete_reason?: boolean;
          require_discount_reason?: boolean;
          recipe_stock_mode?: string;
          recipe_usage_started_at?: string | null;
          recipe_usage_ended_at?: string | null;
          dine_in_duration_minutes?: number;
          theme_preset_id?: string;
          theme_primary_color?: string;
          theme_primary_strong_color?: string;
          theme_primary_soft_color?: string;
          theme_accent_color?: string;
          qr_ordering_mode?: "table_bound" | "session_printed";
          table_open_policy?: "staff_only" | "customer_self";
          music_request_enabled?: boolean;
          music_license_status?: "not_requested" | "pending" | "approved" | "rejected" | "expired";
          music_license_approved_at?: string | null;
          music_license_note?: string | null;
          qr_service_buttons?: Json;
          dine_in_no_expiry?: boolean;
          table_open_auto_ticket?: boolean;
          setup_profile?: Json;
          print_hub_token_hash?: string | null;
          print_hub_last_seen?: string | null;
          print_hub_devices?: Json | null;
          print_hub_devices_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          name?: string;
          slug?: string;
          address?: string | null;
          phone?: string | null;
          logo_url?: string | null;
          currency_code?: string;
          timezone?: string;
          locale?: string;
          is_active?: boolean;
          buffet_enabled?: boolean;
          qr_ordering_enabled?: boolean;
          unified_pos_enabled?: boolean;
          kitchen_queue_enabled?: boolean;
          voice_command_enabled?: boolean;
          voice_ai_fallback_enabled?: boolean;
          notification_voice_enabled?: boolean;
          daily_summary_email_enabled?: boolean;
          closing_time?: string | null;
          report_day_start_hour?: number;
          require_ticket_delete_reason?: boolean;
          require_discount_reason?: boolean;
          recipe_stock_mode?: string;
          recipe_usage_started_at?: string | null;
          recipe_usage_ended_at?: string | null;
          dine_in_duration_minutes?: number;
          theme_preset_id?: string;
          theme_primary_color?: string;
          theme_primary_strong_color?: string;
          theme_primary_soft_color?: string;
          theme_accent_color?: string;
          qr_ordering_mode?: "table_bound" | "session_printed";
          table_open_policy?: "staff_only" | "customer_self";
          music_request_enabled?: boolean;
          music_license_status?: "not_requested" | "pending" | "approved" | "rejected" | "expired";
          music_license_approved_at?: string | null;
          music_license_note?: string | null;
          qr_service_buttons?: Json;
          dine_in_no_expiry?: boolean;
          table_open_auto_ticket?: boolean;
          setup_profile?: Json;
          print_hub_token_hash?: string | null;
          print_hub_last_seen?: string | null;
          print_hub_devices?: Json | null;
          print_hub_devices_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      print_hub_device_tokens: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          device_id: string;
          device_label: string | null;
          token_hash: string;
          created_by: string | null;
          created_at: string;
          last_seen_at: string | null;
          revoked_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          device_id: string;
          device_label?: string | null;
          token_hash: string;
          created_by?: string | null;
          created_at?: string;
          last_seen_at?: string | null;
          revoked_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          device_id?: string;
          device_label?: string | null;
          token_hash?: string;
          created_by?: string | null;
          created_at?: string;
          last_seen_at?: string | null;
          revoked_at?: string | null;
        };
        Relationships: [];
      };
      print_jobs: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          printer_id: string | null;
          target_kind: "ip" | "bt" | "usb";
          target_host: string | null;
          target_device: string | null;
          target_port: number;
          payload_b64: string;
          status: "pending" | "claimed" | "printed" | "failed" | "unknown";
          attempts: number;
          error: string | null;
          claimed_at: string | null;
          printed_at: string | null;
          created_at: string;
          /** U11 — unique source key ของ print intent (NULL = legacy job จาก client enqueue) */
          source_key: string | null;
          /** U11 — ชนิดงานของ intent (NULL = อื่น ๆ / legacy) */
          job_kind: "receipt" | "station_ticket" | null;
          /** v3 — โทเค็นต่อการเคลมหนึ่งครั้ง (ack ต้องส่งกลับให้ตรง) */
          claim_token: string | null;
          lease_expires_at: string | null;
          agent_version: string | null;
          resolution: "printed_confirmed" | "retried" | null;
          resolved_at: string | null;
          resolved_by: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          printer_id?: string | null;
          target_kind?: "ip" | "bt" | "usb";
          target_host?: string | null;
          target_device?: string | null;
          target_port?: number;
          payload_b64: string;
          status?: "pending" | "claimed" | "printed" | "failed" | "unknown";
          attempts?: number;
          error?: string | null;
          claimed_at?: string | null;
          printed_at?: string | null;
          created_at?: string;
          source_key?: string | null;
          job_kind?: "receipt" | "station_ticket" | null;
          claim_token?: string | null;
          lease_expires_at?: string | null;
          agent_version?: string | null;
          resolution?: "printed_confirmed" | "retried" | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          printer_id?: string | null;
          target_kind?: "ip" | "bt" | "usb";
          target_host?: string | null;
          target_device?: string | null;
          target_port?: number;
          payload_b64?: string;
          status?: "pending" | "claimed" | "printed" | "failed" | "unknown";
          attempts?: number;
          error?: string | null;
          claimed_at?: string | null;
          printed_at?: string | null;
          created_at?: string;
          source_key?: string | null;
          job_kind?: "receipt" | "station_ticket" | null;
          claim_token?: string | null;
          lease_expires_at?: string | null;
          agent_version?: string | null;
          resolution?: "printed_confirmed" | "retried" | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
        };
        Relationships: [];
      };
      memberships: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string | null;
          user_id: string;
          role: "super_admin" | "owner" | "admin" | "manager" | "cashier" | "staff";
          invited_at: string;
          joined_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id?: string | null;
          user_id: string;
          role: "super_admin" | "owner" | "admin" | "manager" | "cashier" | "staff";
          invited_at?: string;
          joined_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string | null;
          user_id?: string;
          role?: "super_admin" | "owner" | "admin" | "manager" | "cashier" | "staff";
          invited_at?: string;
          joined_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      membership_permission_overrides: {
        Row: {
          id: string;
          membership_id: string;
          organization_id: string;
          store_id: string | null;
          permission_key: string;
          granted: boolean;
          reason: string;
          granted_by_user_id: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          membership_id: string;
          organization_id: string;
          store_id?: string | null;
          permission_key: string;
          granted: boolean;
          reason?: string;
          granted_by_user_id: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          membership_id?: string;
          organization_id?: string;
          store_id?: string | null;
          permission_key?: string;
          granted?: boolean;
          reason?: string;
          granted_by_user_id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      audit_logs: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string | null;
          actor_user_id: string;
          target_user_id: string | null;
          action: string;
          before: Json | null;
          after: Json | null;
          reason: string | null;
          request_id: string | null;
          ip: string | null;
          user_agent: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id?: string | null;
          actor_user_id: string;
          target_user_id?: string | null;
          action: string;
          before?: Json | null;
          after?: Json | null;
          reason?: string | null;
          request_id?: string | null;
          ip?: string | null;
          user_agent?: string | null;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      categories: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          name: string;
          description: string | null;
          sort_order: number;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          name: string;
          description?: string | null;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          name?: string;
          description?: string | null;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      catalog_barcodes: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          normalized_barcode: string;
          product_id: string | null;
          variant_id: string | null;
          source: "product" | "variant";
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          normalized_barcode: string;
          product_id?: string | null;
          variant_id?: string | null;
          source: "product" | "variant";
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          normalized_barcode?: string;
          product_id?: string | null;
          variant_id?: string | null;
          source?: "product" | "variant";
          created_at?: string;
        };
        Relationships: [];
      };
      products: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          category_id: string;
          menu_link_id: string | null;
          kitchen_station_id: string | null;
          name: string;
          description: string | null;
          barcode: string | null;
          image_url: string | null;
          base_price: number;
          is_active: boolean;
          available_for_pos: boolean;
          available_for_qr: boolean;
          available_for_delivery: boolean;
          delivery_price: number | null;
          delivery_out_of_stock: boolean;
          out_of_stock: boolean;
          online_enabled: boolean;
          unit_label: string | null;
          price_wholesale: number | null;
          price_agent: number | null;
          price_regular: number | null;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          category_id: string;
          menu_link_id?: string | null;
          kitchen_station_id?: string | null;
          name: string;
          description?: string | null;
          barcode?: string | null;
          image_url?: string | null;
          base_price?: number;
          is_active?: boolean;
          available_for_pos?: boolean;
          available_for_qr?: boolean;
          available_for_delivery?: boolean;
          delivery_price?: number | null;
          delivery_out_of_stock?: boolean;
          out_of_stock?: boolean;
          online_enabled?: boolean;
          unit_label?: string | null;
          price_wholesale?: number | null;
          price_agent?: number | null;
          price_regular?: number | null;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          category_id?: string;
          menu_link_id?: string | null;
          kitchen_station_id?: string | null;
          name?: string;
          description?: string | null;
          barcode?: string | null;
          image_url?: string | null;
          base_price?: number;
          is_active?: boolean;
          available_for_pos?: boolean;
          available_for_qr?: boolean;
          available_for_delivery?: boolean;
          delivery_price?: number | null;
          delivery_out_of_stock?: boolean;
          out_of_stock?: boolean;
          online_enabled?: boolean;
          unit_label?: string | null;
          price_wholesale?: number | null;
          price_agent?: number | null;
          price_regular?: number | null;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      kitchen_stations: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          name: string;
          description: string | null;
          sort_order: number;
          is_active: boolean;
          printer_id: string | null;
          stock_side: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          name: string;
          description?: string | null;
          sort_order?: number;
          is_active?: boolean;
          printer_id?: string | null;
          stock_side?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          name?: string;
          description?: string | null;
          sort_order?: number;
          is_active?: boolean;
          printer_id?: string | null;
          stock_side?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      kitchen_station_staff: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          kitchen_station_id: string;
          user_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          kitchen_station_id: string;
          user_id: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          kitchen_station_id?: string;
          user_id?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      catalog_modifier_group_templates: {
        Row: {
          id: string;
          store_id: string;
          name: string;
          selection_type: "single" | "multiple";
          is_required: boolean;
          min_selections: number;
          max_selections: number;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          store_id: string;
          name: string;
          selection_type?: "single" | "multiple";
          is_required?: boolean;
          min_selections?: number;
          max_selections?: number;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          store_id?: string;
          name?: string;
          selection_type?: "single" | "multiple";
          is_required?: boolean;
          min_selections?: number;
          max_selections?: number;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      catalog_modifier_option_templates: {
        Row: {
          id: string;
          group_template_id: string;
          name: string;
          price_adjustment: number;
          is_default: boolean;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          group_template_id: string;
          name: string;
          price_adjustment?: number;
          is_default?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          group_template_id?: string;
          name?: string;
          price_adjustment?: number;
          is_default?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      catalog_variant_templates: {
        Row: {
          id: string;
          store_id: string;
          name: string;
          price_adjustment: number;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          store_id: string;
          name: string;
          price_adjustment?: number;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          store_id?: string;
          name?: string;
          price_adjustment?: number;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      product_variants: {
        Row: {
          id: string;
          product_id: string;
          store_id: string;
          name: string;
          barcode: string | null;
          price_adjustment: number;
          sku: string | null;
          stock_quantity: number | null;
          reserved_quantity: number;
          track_stock: boolean;
          is_active: boolean;
          sort_order: number;
        };
        Insert: {
          id?: string;
          product_id: string;
          store_id?: string;
          name: string;
          barcode?: string | null;
          price_adjustment?: number;
          sku?: string | null;
          stock_quantity?: number | null;
          reserved_quantity?: number;
          track_stock?: boolean;
          is_active?: boolean;
          sort_order?: number;
        };
        Update: {
          id?: string;
          product_id?: string;
          store_id?: string;
          name?: string;
          barcode?: string | null;
          price_adjustment?: number;
          sku?: string | null;
          stock_quantity?: number | null;
          reserved_quantity?: number;
          track_stock?: boolean;
          is_active?: boolean;
          sort_order?: number;
        };
        Relationships: [];
      };
      stock_pools: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          name: string;
          unit_label: string;
          quantity: number;
          reserved_units: number;
          low_stock_threshold: number;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          name: string;
          unit_label: string;
          quantity?: number;
          reserved_units?: number;
          low_stock_threshold?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          name?: string;
          unit_label?: string;
          quantity?: number;
          reserved_units?: number;
          low_stock_threshold?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stock_pools_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_pools_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ];
      };
      variant_stock_links: {
        Row: {
          variant_id: string;
          stock_pool_id: string;
          consumption_quantity: number;
          created_at: string;
        };
        Insert: {
          variant_id: string;
          stock_pool_id: string;
          consumption_quantity: number;
          created_at?: string;
        };
        Update: {
          variant_id?: string;
          stock_pool_id?: string;
          consumption_quantity?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "variant_stock_links_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: true
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variant_stock_links_stock_pool_id_fkey"
            columns: ["stock_pool_id"]
            isOneToOne: false
            referencedRelation: "stock_pools"
            referencedColumns: ["id"]
          },
        ];
      };
      stock_movement_notification_claims: {
        Row: {
          movement_id: string;
          organization_id: string;
          store_id: string;
          claimed_at: string;
        };
        Insert: {
          movement_id: string;
          organization_id: string;
          store_id: string;
          claimed_at?: string;
        };
        Update: {
          movement_id?: string;
          organization_id?: string;
          store_id?: string;
          claimed_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stock_movement_notification_claims_movement_id_fkey"
            columns: ["movement_id"]
            isOneToOne: true
            referencedRelation: "stock_movements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movement_notification_claims_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movement_notification_claims_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ];
      };
      stock_movements: {
        Row: {
          id: string;
          stock_pool_id: string;
          movement_type: "receive" | "set_balance" | "sale" | "cancel_restore" | "item_void_restore" | "migration";
          quantity_delta: number;
          before_quantity: number;
          after_quantity: number;
          reason: string | null;
          reference_type: string | null;
          reference_id: string | null;
          actor_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          stock_pool_id: string;
          movement_type: "receive" | "set_balance" | "sale" | "cancel_restore" | "item_void_restore" | "migration";
          quantity_delta: number;
          before_quantity: number;
          after_quantity: number;
          reason?: string | null;
          reference_type?: string | null;
          reference_id?: string | null;
          actor_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          stock_pool_id?: string;
          movement_type?: "receive" | "set_balance" | "sale" | "cancel_restore" | "item_void_restore" | "migration";
          quantity_delta?: number;
          before_quantity?: number;
          after_quantity?: number;
          reason?: string | null;
          reference_type?: string | null;
          reference_id?: string | null;
          actor_id?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stock_movements_stock_pool_id_fkey"
            columns: ["stock_pool_id"]
            isOneToOne: false
            referencedRelation: "stock_pools"
            referencedColumns: ["id"]
          },
        ];
      };
      product_units: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          product_id: string;
          name: string;
          quantity: number;
          price: number;
          price_wholesale: number | null;
          price_agent: number | null;
          price_regular: number | null;
          barcode: string | null;
          sort_order: number;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          product_id: string;
          name: string;
          quantity: number;
          price: number;
          price_wholesale?: number | null;
          price_agent?: number | null;
          price_regular?: number | null;
          barcode?: string | null;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          product_id?: string;
          name?: string;
          quantity?: number;
          price?: number;
          price_wholesale?: number | null;
          price_agent?: number | null;
          price_regular?: number | null;
          barcode?: string | null;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      modifier_groups: {
        Row: {
          id: string;
          product_id: string;
          name: string;
          selection_type: "single" | "multiple";
          is_required: boolean;
          min_selections: number;
          max_selections: number;
          sort_order: number;
        };
        Insert: {
          id?: string;
          product_id: string;
          name: string;
          selection_type: "single" | "multiple";
          is_required?: boolean;
          min_selections?: number;
          max_selections?: number;
          sort_order?: number;
        };
        Update: {
          id?: string;
          product_id?: string;
          name?: string;
          selection_type?: "single" | "multiple";
          is_required?: boolean;
          min_selections?: number;
          max_selections?: number;
          sort_order?: number;
        };
        Relationships: [];
      };
      modifier_options: {
        Row: {
          id: string;
          modifier_group_id: string;
          name: string;
          price_adjustment: number;
          is_default: boolean;
          is_active: boolean;
          sort_order: number;
        };
        Insert: {
          id?: string;
          modifier_group_id: string;
          name: string;
          price_adjustment?: number;
          is_default?: boolean;
          is_active?: boolean;
          sort_order?: number;
        };
        Update: {
          id?: string;
          modifier_group_id?: string;
          name?: string;
          price_adjustment?: number;
          is_default?: boolean;
          is_active?: boolean;
          sort_order?: number;
        };
        Relationships: [];
      };
      tables: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          number: string;
          label: string | null;
          seats: number | null;
          is_active: boolean;
          qr_enabled: boolean;
          status: "available" | "occupied" | "reserved" | "cleaning";
          current_session_id: string | null;
          session_started_at: string | null;
          session_expires_at: string | null;
          buffet_expiry_notified_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          number: string;
          label?: string | null;
          seats?: number | null;
          is_active?: boolean;
          qr_enabled?: boolean;
          status?: "available" | "occupied" | "reserved" | "cleaning";
          current_session_id?: string | null;
          session_started_at?: string | null;
          session_expires_at?: string | null;
          buffet_expiry_notified_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          number?: string;
          label?: string | null;
          seats?: number | null;
          is_active?: boolean;
          qr_enabled?: boolean;
          status?: "available" | "occupied" | "reserved" | "cleaning";
          current_session_id?: string | null;
          session_started_at?: string | null;
          session_expires_at?: string | null;
          buffet_expiry_notified_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      pos_saved_tickets: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          ticket_number: string;
          label: string;
          cart_snapshot: Json;
          table_id: string | null;
          table_number: string | null;
          customer_name: string | null;
          note: string | null;
          buffet_session_id: string | null;
          ticket_source: string;
          created_by_user_id: string;
          updated_by_user_id: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          ticket_number: string;
          label: string;
          cart_snapshot: Json;
          table_id?: string | null;
          table_number?: string | null;
          customer_name?: string | null;
          note?: string | null;
          buffet_session_id?: string | null;
          ticket_source?: string;
          created_by_user_id: string;
          updated_by_user_id: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          ticket_number?: string;
          label?: string;
          cart_snapshot?: Json;
          table_id?: string | null;
          table_number?: string | null;
          customer_name?: string | null;
          note?: string | null;
          buffet_session_id?: string | null;
          ticket_source?: string;
          created_by_user_id?: string;
          updated_by_user_id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      pos_devices: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          device_key: string;
          label: string | null;
          last_seen_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          device_key: string;
          label?: string | null;
          last_seen_at?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          device_key?: string;
          label?: string | null;
          last_seen_at?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      pos_sync_operations: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          device_id: string;
          operation_type: "create_order";
          status: "pending" | "processing" | "succeeded" | "failed" | "conflict";
          idempotency_key: string;
          catalog_version: string;
          payload: Json;
          result_order_id: string | null;
          error_message: string | null;
          attempt_count: number;
          last_attempt_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          device_id: string;
          operation_type: "create_order";
          status?: "pending" | "processing" | "succeeded" | "failed" | "conflict";
          idempotency_key: string;
          catalog_version: string;
          payload?: Json;
          result_order_id?: string | null;
          error_message?: string | null;
          attempt_count?: number;
          last_attempt_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          device_id?: string;
          operation_type?: "create_order";
          status?: "pending" | "processing" | "succeeded" | "failed" | "conflict";
          idempotency_key?: string;
          catalog_version?: string;
          payload?: Json;
          result_order_id?: string | null;
          error_message?: string | null;
          attempt_count?: number;
          last_attempt_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      customers: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          name: string;
          phone: string | null;
          email: string | null;
          price_tier: "retail" | "wholesale" | "agent" | "regular";
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          name: string;
          phone?: string | null;
          email?: string | null;
          price_tier?: "retail" | "wholesale" | "agent" | "regular";
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          name?: string;
          phone?: string | null;
          email?: string | null;
          price_tier?: "retail" | "wholesale" | "agent" | "regular";
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      customer_member_portal_links: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          token: string;
          label: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          token: string;
          label?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          token?: string;
          label?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      customer_member_otps: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          portal_link_id: string;
          customer_id: string | null;
          purpose: "register" | "login";
          phone: string;
          email: string | null;
          name: string | null;
          code_hash: string;
          attempts: number;
          expires_at: string;
          consumed_at: string | null;
          created_at: string;
          delivery_channel: "campaigns" | "otp_v2";
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          portal_link_id: string;
          customer_id?: string | null;
          purpose: "register" | "login";
          phone: string;
          email?: string | null;
          name?: string | null;
          code_hash: string;
          attempts?: number;
          expires_at: string;
          consumed_at?: string | null;
          created_at?: string;
          delivery_channel?: "campaigns" | "otp_v2";
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          portal_link_id?: string;
          customer_id?: string | null;
          purpose?: "register" | "login";
          phone?: string;
          email?: string | null;
          name?: string | null;
          code_hash?: string;
          attempts?: number;
          expires_at?: string;
          consumed_at?: string | null;
          created_at?: string;
          delivery_channel?: "campaigns" | "otp_v2";
        };
        Relationships: [];
      };
      customer_member_sessions: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          customer_id: string;
          session_token_hash: string;
          expires_at: string;
          created_at: string;
          last_seen_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          customer_id: string;
          session_token_hash: string;
          expires_at: string;
          created_at?: string;
          last_seen_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          customer_id?: string;
          session_token_hash?: string;
          expires_at?: string;
          created_at?: string;
          last_seen_at?: string;
        };
        Relationships: [];
      };
      coupons: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          code: string;
          normalized_code: string;
          name: string;
          discount_type: "amount" | "percentage";
          discount_value: number;
          min_subtotal: number;
          starts_at: string | null;
          ends_at: string | null;
          max_redemptions: number | null;
          max_redemptions_per_customer: number | null;
          customer_ids: string[];
          stackable_with_manual_discount: boolean;
          allow_online: boolean;
          applies_to: "items" | "delivery";
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          code: string;
          normalized_code?: string;
          name: string;
          discount_type: "amount" | "percentage";
          discount_value: number;
          min_subtotal?: number;
          starts_at?: string | null;
          ends_at?: string | null;
          max_redemptions?: number | null;
          max_redemptions_per_customer?: number | null;
          customer_ids?: string[];
          stackable_with_manual_discount?: boolean;
          allow_online?: boolean;
          applies_to?: "items" | "delivery";
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          code?: string;
          normalized_code?: string;
          name?: string;
          discount_type?: "amount" | "percentage";
          discount_value?: number;
          min_subtotal?: number;
          starts_at?: string | null;
          ends_at?: string | null;
          max_redemptions?: number | null;
          max_redemptions_per_customer?: number | null;
          customer_ids?: string[];
          stackable_with_manual_discount?: boolean;
          allow_online?: boolean;
          applies_to?: "items" | "delivery";
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      coupon_redemptions: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          coupon_id: string;
          customer_id: string | null;
          order_id: string;
          discount_amount: number;
          idempotency_key: string;
          voided_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          coupon_id: string;
          customer_id?: string | null;
          order_id: string;
          discount_amount: number;
          idempotency_key: string;
          voided_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          coupon_id?: string;
          customer_id?: string | null;
          order_id?: string;
          discount_amount?: number;
          idempotency_key?: string;
          voided_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      loyalty_accounts: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          customer_id: string;
          points_balance: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          customer_id: string;
          points_balance?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          customer_id?: string;
          points_balance?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      loyalty_rewards: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          name: string;
          description: string | null;
          points_cost: number;
          stock_quantity: number | null;
          reward_type: "discount" | "product";
          discount_kind: "amount" | "percentage" | null;
          discount_value: number | null;
          reward_product_id: string | null;
          image_url: string | null;
          code_mode: "auto" | "manual";
          manual_code: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          name: string;
          description?: string | null;
          points_cost: number;
          stock_quantity?: number | null;
          reward_type?: "discount" | "product";
          discount_kind?: "amount" | "percentage" | null;
          discount_value?: number | null;
          reward_product_id?: string | null;
          image_url?: string | null;
          code_mode?: "auto" | "manual";
          manual_code?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          name?: string;
          description?: string | null;
          points_cost?: number;
          stock_quantity?: number | null;
          reward_type?: "discount" | "product";
          discount_kind?: "amount" | "percentage" | null;
          discount_value?: number | null;
          reward_product_id?: string | null;
          image_url?: string | null;
          code_mode?: "auto" | "manual";
          manual_code?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      loyalty_reward_redemptions: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          reward_id: string;
          account_id: string;
          customer_id: string;
          points_spent: number;
          status: "pending" | "fulfilled" | "cancelled";
          idempotency_key: string;
          voucher_code: string | null;
          coupon_id: string | null;
          expires_at: string | null;
          used_at: string | null;
          used_order_id: string | null;
          created_at: string;
          fulfilled_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          reward_id: string;
          account_id: string;
          customer_id: string;
          points_spent: number;
          status?: "pending" | "fulfilled" | "cancelled";
          idempotency_key: string;
          voucher_code?: string | null;
          coupon_id?: string | null;
          expires_at?: string | null;
          used_at?: string | null;
          used_order_id?: string | null;
          created_at?: string;
          fulfilled_at?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          reward_id?: string;
          account_id?: string;
          customer_id?: string;
          points_spent?: number;
          status?: "pending" | "fulfilled" | "cancelled";
          idempotency_key?: string;
          voucher_code?: string | null;
          coupon_id?: string | null;
          expires_at?: string | null;
          used_at?: string | null;
          used_order_id?: string | null;
          created_at?: string;
          fulfilled_at?: string | null;
        };
        Relationships: [];
      };
      pos_coupon_code_attempts: {
        Row: {
          id: string;
          organization_id: string | null;
          store_id: string;
          user_id: string | null;
          code_normalized: string | null;
          succeeded: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id?: string | null;
          store_id: string;
          user_id?: string | null;
          code_normalized?: string | null;
          succeeded: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string | null;
          store_id?: string;
          user_id?: string | null;
          code_normalized?: string | null;
          succeeded?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      loyalty_settings: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          points_per_currency: number;
          earn_enabled: boolean;
          redeem_enabled: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          points_per_currency?: number;
          earn_enabled?: boolean;
          redeem_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          points_per_currency?: number;
          earn_enabled?: boolean;
          redeem_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      loyalty_ledger: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          account_id: string;
          customer_id: string;
          order_id: string | null;
          type: "earn" | "redeem" | "reversal" | "adjustment";
          points_delta: number;
          reason: string | null;
          reversed_entry_id: string | null;
          idempotency_key: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          account_id: string;
          customer_id: string;
          order_id?: string | null;
          type: "earn" | "redeem" | "reversal" | "adjustment";
          points_delta: number;
          reason?: string | null;
          reversed_entry_id?: string | null;
          idempotency_key: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          account_id?: string;
          customer_id?: string;
          order_id?: string | null;
          type?: "earn" | "redeem" | "reversal" | "adjustment";
          points_delta?: number;
          reason?: string | null;
          reversed_entry_id?: string | null;
          idempotency_key?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      orders: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          order_number: string;
          status: "draft" | "open" | "pending_payment" | "paid" | "refunded" | "voided" | "cancelled";
          table_id: string | null;
          table_number: string | null;
          buffet_session_id: string | null;
          cashier_id: string | null;
          system_account_id: string | null;
          customer_id: string | null;
          coupon_id: string | null;
          coupon_discount_amount: number;
          discount_by_user_id: string | null;
          loyalty_points_earned: number;
          loyalty_points_redeemed: number;
          subtotal: number;
          discount: number;
          discount_note: string | null;
          total: number;
          note: string | null;
          qr_order_source: boolean;
          stock_state: "reserved" | "committed" | "released" | null;
          merged_into_order_id: string | null;
          table_bill_key: string | null;
          prep_status: "new" | "preparing" | "ready" | "served" | "done";
          revision: number;
          created_at: string;
          updated_at: string;
          paid_at: string | null;
          voided_at: string | null;
          void_reason: string | null;
          voided_by_user_id: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          order_number: string;
          status?: "draft" | "open" | "pending_payment" | "paid" | "refunded" | "voided" | "cancelled";
          table_id?: string | null;
          table_number?: string | null;
          buffet_session_id?: string | null;
          cashier_id?: string | null;
          system_account_id?: string | null;
          customer_id?: string | null;
          coupon_id?: string | null;
          coupon_discount_amount?: number;
          discount_by_user_id?: string | null;
          loyalty_points_earned?: number;
          loyalty_points_redeemed?: number;
          subtotal?: number;
          discount?: number;
          discount_note?: string | null;
          total?: number;
          note?: string | null;
          qr_order_source?: boolean;
          stock_state?: "reserved" | "committed" | "released" | null;
          merged_into_order_id?: string | null;
          table_bill_key?: string | null;
          prep_status?: "new" | "preparing" | "ready" | "served" | "done";
          revision?: number;
          created_at?: string;
          updated_at?: string;
          paid_at?: string | null;
          voided_at?: string | null;
          void_reason?: string | null;
          voided_by_user_id?: string | null;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          order_number?: string;
          status?: "draft" | "open" | "pending_payment" | "paid" | "refunded" | "voided" | "cancelled";
          table_id?: string | null;
          table_number?: string | null;
          buffet_session_id?: string | null;
          cashier_id?: string | null;
          system_account_id?: string | null;
          customer_id?: string | null;
          coupon_id?: string | null;
          coupon_discount_amount?: number;
          discount_by_user_id?: string | null;
          loyalty_points_earned?: number;
          loyalty_points_redeemed?: number;
          subtotal?: number;
          discount?: number;
          discount_note?: string | null;
          total?: number;
          note?: string | null;
          qr_order_source?: boolean;
          stock_state?: "reserved" | "committed" | "released" | null;
          merged_into_order_id?: string | null;
          table_bill_key?: string | null;
          prep_status?: "new" | "preparing" | "ready" | "served" | "done";
          revision?: number;
          created_at?: string;
          updated_at?: string;
          paid_at?: string | null;
          voided_at?: string | null;
          void_reason?: string | null;
          voided_by_user_id?: string | null;
        };
        Relationships: [];
      };
      order_item_stock_pool_cutover_provenance: {
        Row: {
          order_item_id: string;
          order_id: string;
          stock_pool_id: string;
          stock_pool_name: string;
          item_quantity: number;
          unit_quantity: number;
          stock_units_per_item: number;
          total_stock_units: number;
          order_created_at: string;
          cutover_at: string;
          cutover_migration: string;
        };
        Insert: {
          order_item_id: string;
          order_id: string;
          stock_pool_id: string;
          stock_pool_name: string;
          item_quantity: number;
          unit_quantity: number;
          stock_units_per_item: number;
          total_stock_units: number;
          order_created_at: string;
          cutover_at: string;
          cutover_migration: string;
        };
        Update: {
          order_item_id?: string;
          order_id?: string;
          stock_pool_id?: string;
          stock_pool_name?: string;
          item_quantity?: number;
          unit_quantity?: number;
          stock_units_per_item?: number;
          total_stock_units?: number;
          order_created_at?: string;
          cutover_at?: string;
          cutover_migration?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_item_stock_pool_cutover_provenance_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: true;
            referencedRelation: "order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_item_stock_pool_cutover_provenance_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_item_stock_pool_cutover_provenance_stock_pool_id_fkey";
            columns: ["stock_pool_id"];
            isOneToOne: false;
            referencedRelation: "stock_pools";
            referencedColumns: ["id"];
          },
        ];
      };
      store_cost_settings: {
        Row: {
          store_id: string;
          organization_id: string;
          open_days_per_month: number;
          target_profit_monthly: number;
          target_food_cost_pct: number;
          other_variable_pct: number;
          price_rounding: "none" | "ceil_1" | "ceil_5" | "ceil_10";
          cash_reserve: number | null;
          updated_at: string;
        };
        Insert: {
          store_id: string;
          organization_id: string;
          open_days_per_month?: number;
          target_profit_monthly?: number;
          target_food_cost_pct?: number;
          other_variable_pct?: number;
          price_rounding?: "none" | "ceil_1" | "ceil_5" | "ceil_10";
          cash_reserve?: number | null;
          updated_at?: string;
        };
        Update: {
          store_id?: string;
          organization_id?: string;
          open_days_per_month?: number;
          target_profit_monthly?: number;
          target_food_cost_pct?: number;
          other_variable_pct?: number;
          price_rounding?: "none" | "ceil_1" | "ceil_5" | "ceil_10";
          cash_reserve?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      store_cost_budgets: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          kind: "monthly" | "startup";
          cost_type: string;
          name: string;
          amount: number;
          useful_life_months: number | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          kind?: "monthly" | "startup";
          cost_type: string;
          name: string;
          amount: number;
          useful_life_months?: number | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          kind?: "monthly" | "startup";
          cost_type?: string;
          name?: string;
          amount?: number;
          useful_life_months?: number | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      ingredients: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          name: string;
          purchase_unit: string;
          usage_unit: string;
          usage_per_purchase: number;
          purchase_price: number;
          yield_pct: number;
          category: string | null;
          own_cup_skip: boolean | null;
          stock_pool_id: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          name: string;
          purchase_unit: string;
          usage_unit: string;
          usage_per_purchase: number;
          purchase_price: number;
          yield_pct?: number;
          category?: string | null;
          own_cup_skip?: boolean | null;
          stock_pool_id?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          name?: string;
          purchase_unit?: string;
          usage_unit?: string;
          usage_per_purchase?: number;
          purchase_price?: number;
          yield_pct?: number;
          category?: string | null;
          own_cup_skip?: boolean | null;
          stock_pool_id?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      ingredient_price_history: {
        Row: {
          id: string;
          ingredient_id: string;
          purchase_price: number;
          recorded_by: string | null;
          recorded_at: string;
        };
        Insert: {
          id?: string;
          ingredient_id: string;
          purchase_price: number;
          recorded_by?: string | null;
          recorded_at?: string;
        };
        Update: {
          id?: string;
          ingredient_id?: string;
          purchase_price?: number;
          recorded_by?: string | null;
          recorded_at?: string;
        };
        Relationships: [];
      };
      recipe_lines: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          product_id: string;
          variant_id: string | null;
          modifier_option_id: string | null;
          ingredient_id: string;
          quantity: number;
          replaces_ingredient_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          product_id: string;
          variant_id?: string | null;
          modifier_option_id?: string | null;
          ingredient_id: string;
          quantity: number;
          replaces_ingredient_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          product_id?: string;
          variant_id?: string | null;
          modifier_option_id?: string | null;
          ingredient_id?: string;
          quantity?: number;
          replaces_ingredient_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      product_cost_settings: {
        Row: {
          product_id: string;
          organization_id: string;
          store_id: string;
          packaging_cost: number;
          target_food_cost_pct: number | null;
          updated_at: string;
        };
        Insert: {
          product_id: string;
          organization_id: string;
          store_id: string;
          packaging_cost?: number;
          target_food_cost_pct?: number | null;
          updated_at?: string;
        };
        Update: {
          product_id?: string;
          organization_id?: string;
          store_id?: string;
          packaging_cost?: number;
          target_food_cost_pct?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      cost_allocation_templates: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          product_id: string | null;
          ingredient_pct: number;
          packaging_pct: number;
          labor_pct: number;
          overhead_pct: number;
          profit_pct: number;
          effective_from: string;
          created_by: string | null;
          created_at: string;
          use_store_default: boolean;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          product_id?: string | null;
          ingredient_pct: number;
          packaging_pct: number;
          labor_pct: number;
          overhead_pct: number;
          profit_pct: number;
          effective_from?: string;
          created_by?: string | null;
          created_at?: string;
          use_store_default?: boolean;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          product_id?: string | null;
          use_store_default?: boolean;
          ingredient_pct?: number;
          packaging_pct?: number;
          labor_pct?: number;
          overhead_pct?: number;
          profit_pct?: number;
          effective_from?: string;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      order_item_costs: {
        Row: {
          order_item_id: string;
          order_id: string;
          organization_id: string;
          store_id: string;
          product_id: string | null;
          variant_id: string | null;
          unit_cost: number | null;
          packaging_cost: number | null;
          snapshot_at: string;
        };
        Insert: {
          order_item_id: string;
          order_id: string;
          organization_id: string;
          store_id: string;
          product_id?: string | null;
          variant_id?: string | null;
          unit_cost?: number | null;
          packaging_cost?: number | null;
          snapshot_at?: string;
        };
        Update: {
          order_item_id?: string;
          order_id?: string;
          organization_id?: string;
          store_id?: string;
          product_id?: string | null;
          variant_id?: string | null;
          unit_cost?: number | null;
          packaging_cost?: number | null;
          snapshot_at?: string;
        };
        Relationships: [];
      };
      pos_cancel_events: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          kind: "bill" | "ticket";
          source: "staff" | "customer" | "delivery" | "system";
          order_id: string | null;
          ticket_id: string | null;
          bill_number: string;
          bill_status: "voided" | "cancelled" | "refunded" | null;
          amount: number;
          items: Json;
          reason: string | null;
          actor_user_id: string | null;
          opened_by_user_id: string | null;
          opened_at: string | null;
          occurred_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      order_items: {
        Row: {
          id: string;
          order_id: string;
          product_id: string;
          product_name: string;
          variant_id: string | null;
          variant_name: string | null;
          kitchen_station_id: string | null;
          kitchen_station_name: string | null;
          station_side: "bar" | "kitchen" | null;
          unit_id: string | null;
          unit_name: string | null;
          unit_quantity: number;
          modifiers: Json;
          quantity: number;
          unit_price: number;
          total_price: number;
          discount_amount: number;
          discount_type: "amount" | "percentage" | null;
          discount_value: number | null;
          discount_note: string | null;
          note: string | null;
          voided: boolean;
          voided_reason: string | null;
          fulfillment_status: "new" | "preparing" | "ready" | "served";
          fulfillment_version: number;
          stock_pool_id: string | null;
          stock_pool_name: string | null;
          stock_units_per_item: number | null;
        };
        Insert: {
          id?: string;
          order_id: string;
          product_id: string;
          product_name: string;
          variant_id?: string | null;
          variant_name?: string | null;
          kitchen_station_id?: string | null;
          kitchen_station_name?: string | null;
          unit_id?: string | null;
          unit_name?: string | null;
          unit_quantity?: number;
          modifiers?: Json;
          quantity: number;
          unit_price: number;
          total_price: number;
          discount_amount?: number;
          discount_type?: "amount" | "percentage" | null;
          discount_value?: number | null;
          discount_note?: string | null;
          note?: string | null;
          voided?: boolean;
          voided_reason?: string | null;
          fulfillment_status?: "new" | "preparing" | "ready" | "served";
          fulfillment_version?: number;
          stock_pool_id?: string | null;
          stock_pool_name?: string | null;
          stock_units_per_item?: number | null;
        };
        Update: {
          id?: string;
          order_id?: string;
          product_id?: string;
          product_name?: string;
          variant_id?: string | null;
          variant_name?: string | null;
          kitchen_station_id?: string | null;
          kitchen_station_name?: string | null;
          unit_id?: string | null;
          unit_name?: string | null;
          unit_quantity?: number;
          modifiers?: Json;
          quantity?: number;
          unit_price?: number;
          total_price?: number;
          discount_amount?: number;
          discount_type?: "amount" | "percentage" | null;
          discount_value?: number | null;
          discount_note?: string | null;
          note?: string | null;
          voided?: boolean;
          voided_reason?: string | null;
          fulfillment_status?: "new" | "preparing" | "ready" | "served";
          fulfillment_version?: number;
          stock_pool_id?: string | null;
          stock_pool_name?: string | null;
          stock_units_per_item?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "order_items_stock_pool_id_fkey"
            columns: ["stock_pool_id"]
            isOneToOne: false
            referencedRelation: "stock_pools"
            referencedColumns: ["id"]
          },
        ];
      };
      payments: {
        Row: {
          id: string;
          order_id: string;
          method: "cash" | "qr_promptpay" | "credit_card" | "bank_transfer" | "other";
          amount: number;
          status: "pending" | "completed" | "failed" | "refunded";
          reference: string | null;
          received_amount: number | null;
          change_amount: number | null;
          processed_at: string;
          processed_by_user_id: string;
          original_method: "cash" | "qr_promptpay" | "credit_card" | "bank_transfer" | "other" | null;
          method_changed_at: string | null;
          method_changed_by_user_id: string | null;
          method_change_reason: string | null;
        };
        Insert: {
          id?: string;
          order_id: string;
          method: "cash" | "qr_promptpay" | "credit_card" | "bank_transfer" | "other";
          amount: number;
          status?: "pending" | "completed" | "failed" | "refunded";
          reference?: string | null;
          received_amount?: number | null;
          change_amount?: number | null;
          processed_at?: string;
          processed_by_user_id: string;
          original_method?: "cash" | "qr_promptpay" | "credit_card" | "bank_transfer" | "other" | null;
          method_changed_at?: string | null;
          method_changed_by_user_id?: string | null;
          method_change_reason?: string | null;
        };
        Update: {
          id?: string;
          order_id?: string;
          method?: "cash" | "qr_promptpay" | "credit_card" | "bank_transfer" | "other";
          amount?: number;
          status?: "pending" | "completed" | "failed" | "refunded";
          reference?: string | null;
          received_amount?: number | null;
          change_amount?: number | null;
          processed_at?: string;
          processed_by_user_id?: string;
          original_method?: "cash" | "qr_promptpay" | "credit_card" | "bank_transfer" | "other" | null;
          method_changed_at?: string | null;
          method_changed_by_user_id?: string | null;
          method_change_reason?: string | null;
        };
        Relationships: [];
      };
      accounting_categories: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          name: string;
          cost_type: string | null;
          type: "income" | "expense" | "cash_adjustment";
          is_default: boolean;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          name: string;
          cost_type?: string | null;
          type: "income" | "expense" | "cash_adjustment";
          is_default?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          name?: string;
          cost_type?: string | null;
          type?: "income" | "expense" | "cash_adjustment";
          is_default?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      transactions: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          type: "income" | "expense" | "cash_adjustment";
          category_id: string;
          category_name: string;
          amount: number;
          note: string | null;
          date: string;
          created_by_user_id: string;
          order_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          type: "income" | "expense" | "cash_adjustment";
          category_id: string;
          category_name: string;
          amount: number;
          note?: string | null;
          date: string;
          created_by_user_id: string;
          order_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          type?: "income" | "expense" | "cash_adjustment";
          category_id?: string;
          category_name?: string;
          amount?: number;
          note?: string | null;
          date?: string;
          created_by_user_id?: string;
          order_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      cash_ledger_entries: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          type: "open" | "close" | "adjustment" | "pos_sale" | "expense" | "income";
          amount: number;
          balance_after: number;
          transaction_id: string | null;
          order_id: string | null;
          note: string | null;
          created_by_user_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          type: "open" | "close" | "adjustment" | "pos_sale" | "expense" | "income";
          amount: number;
          balance_after: number;
          transaction_id?: string | null;
          order_id?: string | null;
          note?: string | null;
          created_by_user_id: string;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      cash_sessions: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          status: "open" | "closed";
          opening_float: number;
          opened_by_user_id: string;
          opened_at: string;
          open_note: string | null;
          closing_count: number | null;
          cash_sales: number | null;
          expected_cash: number | null;
          variance: number | null;
          closed_by_user_id: string | null;
          closed_at: string | null;
          close_note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          status?: "open" | "closed";
          opening_float?: number;
          opened_by_user_id: string;
          opened_at?: string;
          open_note?: string | null;
          closing_count?: number | null;
          cash_sales?: number | null;
          expected_cash?: number | null;
          variance?: number | null;
          closed_by_user_id?: string | null;
          closed_at?: string | null;
          close_note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      service_requests: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          table_id: string;
          table_number: string;
          type: "call_staff" | "request_water" | "request_condiment" | "request_bill";
          status: "pending" | "resolved";
          note: string | null;
          created_at: string;
          resolved_at: string | null;
          resolved_by_user_id: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          table_id: string;
          table_number: string;
          type: "call_staff" | "request_water" | "request_condiment" | "request_bill";
          status?: "pending" | "resolved";
          note?: string | null;
          created_at?: string;
          resolved_at?: string | null;
          resolved_by_user_id?: string | null;
        };
        Update: {
          status?: "pending" | "resolved";
          note?: string | null;
          resolved_at?: string | null;
          resolved_by_user_id?: string | null;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string | null;
          type: string;
          title: string | null;
          message: string;
          metadata: Json;
          status: "new" | "acknowledged";
          acknowledged_by: string | null;
          acknowledged_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id?: string | null;
          type: string;
          title?: string | null;
          message: string;
          metadata?: Json;
          status?: "new" | "acknowledged";
          acknowledged_by?: string | null;
          acknowledged_at?: string | null;
          created_at?: string;
        };
        Update: {
          status?: "new" | "acknowledged";
          acknowledged_by?: string | null;
          acknowledged_at?: string | null;
        };
        Relationships: [];
      };
      music_requests: {
        Row: {
          id: string;
          store_id: string;
          organization_id: string;
          table_id: string | null;
          table_number: string | null;
          session_id: string | null;
          requester_label: string | null;
          song_title: string;
          bump_of_request_id: string | null;
          artist_name: string | null;
          note: string | null;
          status: "pending" | "approved" | "played" | "rejected" | "skipped" | "expired";
          requested_at: string;
          decided_at: string | null;
          decided_by: string | null;
          played_at: string | null;
          youtube_video_id: string | null;
          youtube_title: string | null;
          thumbnail_url: string | null;
          duration_seconds: number | null;
          donation_amount: number;
          donation_status: "none" | "pending" | "verified" | "rejected";
          donation_slip_url: string | null;
          donation_ref: string | null;
          donation_play_now: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          store_id: string;
          organization_id: string;
          table_id?: string | null;
          table_number?: string | null;
          session_id?: string | null;
          requester_label?: string | null;
          song_title: string;
          bump_of_request_id: string | null;
          artist_name?: string | null;
          note?: string | null;
          status?: "pending" | "approved" | "played" | "rejected" | "skipped" | "expired";
          requested_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          played_at?: string | null;
          youtube_video_id?: string | null;
          youtube_title?: string | null;
          thumbnail_url?: string | null;
          duration_seconds?: number | null;
          donation_amount?: number;
          donation_status?: "none" | "pending" | "verified" | "rejected";
          donation_slip_url?: string | null;
          donation_ref?: string | null;
          donation_play_now?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: "pending" | "approved" | "played" | "rejected" | "skipped" | "expired";
          decided_at?: string | null;
          decided_by?: string | null;
          played_at?: string | null;
          youtube_video_id?: string | null;
          youtube_title?: string | null;
          thumbnail_url?: string | null;
          duration_seconds?: number | null;
          donation_amount?: number;
          donation_status?: "none" | "pending" | "verified" | "rejected";
          donation_slip_url?: string | null;
          donation_ref?: string | null;
          donation_play_now?: boolean;
          bump_of_request_id?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      music_request_audit_logs: {
        Row: {
          id: string;
          store_id: string;
          music_request_id: string | null;
          actor_user_id: string | null;
          actor_type: "customer" | "staff" | "system";
          action: string;
          details: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          store_id: string;
          music_request_id?: string | null;
          actor_user_id?: string | null;
          actor_type: "customer" | "staff" | "system";
          action: string;
          details?: Json;
          created_at?: string;
        };
        Update: {
          details?: Json;
        };
        Relationships: [];
      };
      store_music_player_settings: {
        Row: {
          store_id: string;
          organization_id: string;
          player_enabled: boolean;
          auto_approve: boolean;
          donation_enabled: boolean;
          min_donation: number;
          play_now_price: number;
          interrupt_base_on_request: boolean;
          customer_screen_enabled: boolean;
          max_duration_seconds: number;
          base_playlist: Json;
          licensing_acknowledged_at: string | null;
          updated_at: string;
        };
        Insert: {
          store_id: string;
          organization_id: string;
          player_enabled?: boolean;
          auto_approve?: boolean;
          donation_enabled?: boolean;
          min_donation?: number;
          play_now_price?: number;
          interrupt_base_on_request?: boolean;
          customer_screen_enabled?: boolean;
          max_duration_seconds?: number;
          base_playlist?: Json;
          licensing_acknowledged_at?: string | null;
          updated_at?: string;
        };
        Update: {
          player_enabled?: boolean;
          auto_approve?: boolean;
          donation_enabled?: boolean;
          min_donation?: number;
          play_now_price?: number;
          interrupt_base_on_request?: boolean;
          customer_screen_enabled?: boolean;
          max_duration_seconds?: number;
          base_playlist?: Json;
          licensing_acknowledged_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      store_now_playing: {
        Row: {
          store_id: string;
          music_request_id: string | null;
          playback_state: string;
          position_at: string | null;
          position_seconds: number | null;
          source: "request" | "base";
          youtube_video_id: string | null;
          title: string | null;
          duration_seconds: number | null;
          resume_base_video_id: string | null;
          resume_base_title: string | null;
          started_at: string;
          updated_at: string;
        };
        Insert: {
          store_id: string;
          music_request_id?: string | null;
          playback_state?: string;
          position_at?: string | null;
          position_seconds?: number | null;
          source?: "request" | "base";
          youtube_video_id?: string | null;
          title?: string | null;
          duration_seconds?: number | null;
          resume_base_video_id?: string | null;
          resume_base_title?: string | null;
          started_at?: string;
          updated_at?: string;
        };
        Update: {
          music_request_id?: string | null;
          playback_state?: string;
          position_at?: string | null;
          position_seconds?: number | null;
          source?: "request" | "base";
          youtube_video_id?: string | null;
          title?: string | null;
          duration_seconds?: number | null;
          resume_base_video_id?: string | null;
          resume_base_title?: string | null;
          started_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      store_play_history: {
        Row: {
          id: string;
          store_id: string;
          music_request_id: string | null;
          source: "request" | "base";
          youtube_video_id: string | null;
          title: string | null;
          played_at: string;
        };
        Insert: {
          id?: string;
          store_id: string;
          music_request_id?: string | null;
          source?: "request" | "base";
          youtube_video_id?: string | null;
          title?: string | null;
          played_at?: string;
        };
        Update: {
          title?: string | null;
        };
        Relationships: [];
      };
      employee_self_info_requests: {
        Row: {
          id: string
          organization_id: string
          store_id: string
          user_id: string
          changes: Json
          status: string
          review_note: string | null
          reviewed_by: string | null
          reviewed_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          organization_id: string
          store_id: string
          user_id: string
          changes: Json
          status?: string
          review_note?: string | null
          reviewed_by?: string | null
          reviewed_at?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          organization_id?: string
          store_id?: string
          user_id?: string
          changes?: Json
          status?: string
          review_note?: string | null
          reviewed_by?: string | null
          reviewed_at?: string | null
          created_at?: string
        }
        Relationships: []
      }
      employee_self_info: {
        Row: {
          id: string
          organization_id: string
          store_id: string
          user_id: string
          full_name: string | null
          bank_name: string | null
          bank_account_no: string | null
          bank_account_name: string | null
          nickname: string | null
          phone: string | null
          birth_date: string | null
          address: string | null
          emergency_contact_name: string | null
          emergency_contact_phone: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          organization_id: string
          store_id: string
          user_id: string
          full_name?: string | null
          bank_name?: string | null
          bank_account_no?: string | null
          bank_account_name?: string | null
          nickname?: string | null
          phone?: string | null
          birth_date?: string | null
          address?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          organization_id?: string
          store_id?: string
          user_id?: string
          full_name?: string | null
          bank_name?: string | null
          bank_account_no?: string | null
          bank_account_name?: string | null
          nickname?: string | null
          phone?: string | null
          birth_date?: string | null
          address?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      employee_profiles: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          display_name: string | null;
          pay_type: "monthly" | "daily" | "hourly";
          monthly_salary: number;
          daily_rate: number;
          hourly_rate: number;
          expected_start_time: string | null;
          late_grace_minutes: number;
          late_penalty_amount: number;
          absent_penalty_amount: number;
          working_days: number[];
          ot_eligible: boolean;
          employee_code: string | null;
          full_name: string | null;
          position: string | null;
          employment_type: "permanent" | "daily" | "part_time" | "temporary";
          permanent_since: string | null;
          seniority_start_date: string | null;
          employment_end_date: string | null;
          bank_name: string | null;
          bank_account_no: string | null;
          bank_account_name: string | null;
          sso_enabled: boolean;
          withholding_tax_rate: number;
          pay_frequency: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          display_name?: string | null;
          pay_type?: "monthly" | "daily" | "hourly";
          monthly_salary?: number;
          daily_rate?: number;
          hourly_rate?: number;
          expected_start_time?: string | null;
          late_grace_minutes?: number;
          late_penalty_amount?: number;
          absent_penalty_amount?: number;
          working_days?: number[];
          ot_eligible?: boolean;
          employee_code?: string | null;
          full_name?: string | null;
          position?: string | null;
          employment_type?: "permanent" | "daily" | "part_time" | "temporary";
          permanent_since?: string | null;
          seniority_start_date?: string | null;
          employment_end_date?: string | null;
          bank_name?: string | null;
          bank_account_no?: string | null;
          bank_account_name?: string | null;
          sso_enabled?: boolean;
          withholding_tax_rate?: number;
          pay_frequency?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          display_name?: string | null;
          pay_type?: "monthly" | "daily" | "hourly";
          monthly_salary?: number;
          daily_rate?: number;
          hourly_rate?: number;
          expected_start_time?: string | null;
          late_grace_minutes?: number;
          late_penalty_amount?: number;
          absent_penalty_amount?: number;
          working_days?: number[];
          ot_eligible?: boolean;
          employee_code?: string | null;
          full_name?: string | null;
          position?: string | null;
          employment_type?: "permanent" | "daily" | "part_time" | "temporary";
          permanent_since?: string | null;
          seniority_start_date?: string | null;
          employment_end_date?: string | null;
          bank_name?: string | null;
          bank_account_no?: string | null;
          bank_account_name?: string | null;
          sso_enabled?: boolean;
          withholding_tax_rate?: number;
          pay_frequency?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      store_hr_settings: {
        Row: {
          store_id: string;
          organization_id: string;
          regular_hours_per_day: number;
          half_day_max_hours: number;
          ot_multiplier: number;
          ot_daily_cap_hours: number;
          late_penalty_per_minute: number;
          late_penalty_max_per_day: number;
          absent_penalty_per_day: number;
          backdated_rights_per_month: number;
          payslip_legal_name: string | null;
          payslip_address: string | null;
          payslip_tax_id: string | null;
          feat_sales_target_bar: boolean;
          feat_sales_bonus: boolean;
          feat_skill_pay: boolean;
          feat_seniority_pay: boolean;
          feat_social_security: boolean;
          feat_withholding_tax: boolean;
          feat_pay_cycle: boolean;
          feat_my_payslip: boolean;
          feat_payroll_notifications: boolean;
          pay_cycle_start_day: number;
          pay_day: number;
          skill_tiers: Json;
          seniority_tiers: Json;
          sales_bonus_tiers: Json;
          sales_bonus_channels: string[];
          sales_bonus_late_max_minutes: number | null;
          sales_record_bonus: number;
          sales_record_mode: "replace" | "stack";
          sales_record_baseline: number;
          sso_rate: number;
          sso_wage_floor: number;
          sso_wage_ceiling: number;
          wht_mode: "manual" | "percent";
          working_days: number[];
          ot_mode: "daily" | "scheduled";
          ot_overflow_pay: "regular" | "none";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          store_id: string;
          organization_id: string;
          regular_hours_per_day?: number;
          half_day_max_hours?: number;
          ot_multiplier?: number;
          ot_daily_cap_hours?: number;
          late_penalty_per_minute?: number;
          late_penalty_max_per_day?: number;
          absent_penalty_per_day?: number;
          backdated_rights_per_month?: number;
          payslip_legal_name?: string | null;
          payslip_address?: string | null;
          payslip_tax_id?: string | null;
          feat_sales_target_bar?: boolean;
          feat_sales_bonus?: boolean;
          feat_skill_pay?: boolean;
          feat_seniority_pay?: boolean;
          feat_social_security?: boolean;
          feat_withholding_tax?: boolean;
          feat_pay_cycle?: boolean;
          feat_my_payslip?: boolean;
          feat_payroll_notifications?: boolean;
          pay_cycle_start_day?: number;
          pay_day?: number;
          skill_tiers?: Json;
          seniority_tiers?: Json;
          sales_bonus_tiers?: Json;
          sales_bonus_channels?: string[];
          sales_bonus_late_max_minutes?: number | null;
          sales_record_bonus?: number;
          sales_record_mode?: "replace" | "stack";
          sales_record_baseline?: number;
          sso_rate?: number;
          sso_wage_floor?: number;
          sso_wage_ceiling?: number;
          wht_mode?: "manual" | "percent";
          working_days?: number[];
          ot_mode?: "daily" | "scheduled";
          ot_overflow_pay?: "regular" | "none";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          regular_hours_per_day?: number;
          half_day_max_hours?: number;
          ot_multiplier?: number;
          ot_daily_cap_hours?: number;
          late_penalty_per_minute?: number;
          late_penalty_max_per_day?: number;
          absent_penalty_per_day?: number;
          backdated_rights_per_month?: number;
          payslip_legal_name?: string | null;
          payslip_address?: string | null;
          payslip_tax_id?: string | null;
          feat_sales_target_bar?: boolean;
          feat_sales_bonus?: boolean;
          feat_skill_pay?: boolean;
          feat_seniority_pay?: boolean;
          feat_social_security?: boolean;
          feat_withholding_tax?: boolean;
          feat_pay_cycle?: boolean;
          feat_my_payslip?: boolean;
          feat_payroll_notifications?: boolean;
          pay_cycle_start_day?: number;
          pay_day?: number;
          skill_tiers?: Json;
          seniority_tiers?: Json;
          sales_bonus_tiers?: Json;
          sales_bonus_channels?: string[];
          sales_bonus_late_max_minutes?: number | null;
          sales_record_bonus?: number;
          sales_record_mode?: "replace" | "stack";
          sales_record_baseline?: number;
          sso_rate?: number;
          sso_wage_floor?: number;
          sso_wage_ceiling?: number;
          wht_mode?: "manual" | "percent";
          working_days?: number[];
          ot_mode?: "daily" | "scheduled";
          ot_overflow_pay?: "regular" | "none";
          updated_at?: string;
        };
        Relationships: [];
      };
      store_ot_days: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          date: string;
          cap_hours: number;
          multiplier: number | null;
          user_ids: string[];
          note: string | null;
          updated_by_user_id: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          date: string;
          cap_hours: number;
          multiplier?: number | null;
          user_ids: string[];
          note?: string | null;
          updated_by_user_id: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          cap_hours?: number;
          multiplier?: number | null;
          user_ids?: string[];
          note?: string | null;
          updated_by_user_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      store_floor_plan_drafts: {
        Row: {
          store_id: string;
          organization_id: string;
          plan: Json;
          revision: number;
          updated_at: string;
        };
        Insert: {
          store_id: string;
          organization_id: string;
          plan: Json;
          revision: number;
          updated_at?: string;
        };
        Update: {
          plan?: Json;
          revision?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      store_floor_plan_published: {
        Row: {
          store_id: string;
          organization_id: string;
          plan: Json;
          revision: number;
          source_draft_revision: number;
          published_at: string;
        };
        Insert: {
          store_id: string;
          organization_id: string;
          plan: Json;
          revision: number;
          source_draft_revision: number;
          published_at?: string;
        };
        Update: {
          plan?: Json;
          revision?: number;
          source_draft_revision?: number;
          published_at?: string;
        };
        Relationships: [];
      };
      store_holidays: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          date: string;
          name: string | null;
          created_by_user_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          date: string;
          name?: string | null;
          created_by_user_id: string;
          created_at?: string;
        };
        Update: {
          name?: string | null;
        };
        Relationships: [];
      };
      payroll_adjustments: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          employee_name: string;
          date: string;
          type: "penalty" | "bonus" | "leave" | "absent" | "late" | "withholding_tax" | "delivery_pay";
          amount: number;
          note: string | null;
          created_by_user_id: string;
          created_at: string;
          online_order_id: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          employee_name: string;
          date: string;
          type: "penalty" | "bonus" | "leave" | "absent" | "late" | "withholding_tax" | "delivery_pay";
          amount: number;
          note?: string | null;
          created_by_user_id: string;
          created_at?: string;
          online_order_id?: string | null;
        };
        Update: never;
        Relationships: [];
      };
      leave_requests: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          employee_name: string;
          leave_type: "sick" | "personal" | "vacation";
          date_from: string;
          date_to: string;
          reason: string | null;
          image_path: string | null;
          status: "pending" | "approved" | "rejected" | "cancelled";
          decided_by_user_id: string | null;
          decided_at: string | null;
          decision_note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          user_id?: string;
          employee_name?: string;
          leave_type?: "sick" | "personal" | "vacation";
          date_from?: string;
          date_to?: string;
          reason?: string | null;
          image_path?: string | null;
          status?: "pending" | "approved" | "rejected" | "cancelled";
          decided_by_user_id?: string | null;
          decided_at?: string | null;
          decision_note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          user_id?: string;
          employee_name?: string;
          leave_type?: "sick" | "personal" | "vacation";
          date_from?: string;
          date_to?: string;
          reason?: string | null;
          image_path?: string | null;
          status?: "pending" | "approved" | "rejected" | "cancelled";
          decided_by_user_id?: string | null;
          decided_at?: string | null;
          decision_note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      attendance_backdate_requests: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          employee_name: string;
          attendance_record_id: string | null;
          date: string;
          clock_in_at: string;
          clock_out_at: string;
          note: string | null;
          status: "pending" | "approved" | "rejected" | "cancelled";
          decided_by_user_id: string | null;
          decided_at: string | null;
          decision_note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          user_id?: string;
          employee_name?: string;
          attendance_record_id?: string | null;
          date?: string;
          clock_in_at?: string;
          clock_out_at?: string;
          note?: string | null;
          status?: "pending" | "approved" | "rejected" | "cancelled";
          decided_by_user_id?: string | null;
          decided_at?: string | null;
          decision_note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          user_id?: string;
          employee_name?: string;
          attendance_record_id?: string | null;
          date?: string;
          clock_in_at?: string;
          clock_out_at?: string;
          note?: string | null;
          status?: "pending" | "approved" | "rejected" | "cancelled";
          decided_by_user_id?: string | null;
          decided_at?: string | null;
          decision_note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      attendance_records: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          employee_name: string;
          date: string;
          clock_in_at: string;
          clock_out_at: string | null;
          clock_in_lat: number | null;
          clock_in_lng: number | null;
          clock_in_location_label: string | null;
          clock_out_lat: number | null;
          clock_out_lng: number | null;
          clock_out_location_label: string | null;
          status: "active" | "completed" | "backdated" | "adjusted" | "abandoned";
          note: string | null;
          adjusted_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          user_id: string;
          employee_name: string;
          date: string;
          clock_in_at: string;
          clock_out_at?: string | null;
          clock_in_lat?: number | null;
          clock_in_lng?: number | null;
          clock_in_location_label?: string | null;
          clock_out_lat?: number | null;
          clock_out_lng?: number | null;
          clock_out_location_label?: string | null;
          status?: "active" | "completed" | "backdated" | "adjusted" | "abandoned";
          note?: string | null;
          adjusted_by_user_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          user_id?: string;
          employee_name?: string;
          date?: string;
          clock_in_at?: string;
          clock_out_at?: string | null;
          clock_in_lat?: number | null;
          clock_in_lng?: number | null;
          clock_in_location_label?: string | null;
          clock_out_lat?: number | null;
          clock_out_lng?: number | null;
          clock_out_location_label?: string | null;
          status?: "active" | "completed" | "backdated" | "adjusted" | "abandoned";
          note?: string | null;
          adjusted_by_user_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      attendance_settings: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          geofence_enabled: boolean;
          geofence_center_lat: number | null;
          geofence_center_lng: number | null;
          geofence_radius_meters: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          geofence_enabled?: boolean;
          geofence_center_lat?: number | null;
          geofence_center_lng?: number | null;
          geofence_radius_meters?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          geofence_enabled?: boolean;
          geofence_center_lat?: number | null;
          geofence_center_lng?: number | null;
          geofence_radius_meters?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      buffet_sessions: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          table_id: string | null;
          package_name: string;
          price_per_guest: number;
          guest_count: number;
          started_at: string;
          ended_at: string | null;
          status: "open" | "closed";
          order_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          table_id?: string | null;
          package_name: string;
          price_per_guest: number;
          guest_count: number;
          started_at?: string;
          ended_at?: string | null;
          status?: "open" | "closed";
          order_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          table_id?: string | null;
          package_name?: string;
          price_per_guest?: number;
          guest_count?: number;
          started_at?: string;
          ended_at?: string | null;
          status?: "open" | "closed";
          order_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      receipt_settings: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          store_name: string;
          address: string | null;
          phone: string | null;
          tax_id: string | null;
          show_tax_id: boolean;
          show_qr_payment: boolean;
          promptpay_id: string | null;
          header_text: string | null;
          footer_text: string | null;
          logo_url: string | null;
          footer_image_url: string | null;
          /** ข้อความกำกับใต้รูป QR ท้ายใบเสร็จ */
          footer_image_label: string | null;
          /** ซ่อนรูปท้ายใบเมื่อใบนั้นมี QR ของระบบ */
          footer_image_hide_with_system_qr: boolean;
          auto_print_receipt: boolean;
          auto_print_station_tickets: boolean;
          kitchen_failover: boolean | null;
          paper_width: "58mm" | "80mm";
          print_copies: number;
          show_vat_breakdown: boolean;
          vat_rate: number;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          store_name: string;
          address?: string | null;
          phone?: string | null;
          tax_id?: string | null;
          show_tax_id?: boolean;
          show_qr_payment?: boolean;
          promptpay_id?: string | null;
          header_text?: string | null;
          footer_text?: string | null;
          logo_url?: string | null;
          footer_image_url?: string | null;
          footer_image_label?: string | null;
          footer_image_hide_with_system_qr?: boolean;
          auto_print_receipt?: boolean;
          auto_print_station_tickets?: boolean;
          kitchen_failover?: boolean | null;
          paper_width?: "58mm" | "80mm";
          print_copies?: number;
          show_vat_breakdown?: boolean;
          vat_rate?: number;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          store_name?: string;
          address?: string | null;
          phone?: string | null;
          tax_id?: string | null;
          show_tax_id?: boolean;
          show_qr_payment?: boolean;
          promptpay_id?: string | null;
          header_text?: string | null;
          footer_text?: string | null;
          logo_url?: string | null;
          footer_image_url?: string | null;
          footer_image_label?: string | null;
          footer_image_hide_with_system_qr?: boolean;
          auto_print_receipt?: boolean;
          auto_print_station_tickets?: boolean;
          kitchen_failover?: boolean | null;
          paper_width?: "58mm" | "80mm";
          print_copies?: number;
          show_vat_breakdown?: boolean;
          vat_rate?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      customer_display_settings: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          ad_enabled: boolean;
          ad_layout: "single" | "split";
          top_slot_enabled: boolean;
          bottom_slot_enabled: boolean;
          slide_interval_seconds: number;
          top_slides: Json;
          bottom_slides: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          ad_enabled?: boolean;
          ad_layout?: "single" | "split";
          top_slot_enabled?: boolean;
          bottom_slot_enabled?: boolean;
          slide_interval_seconds?: number;
          top_slides?: Json;
          bottom_slides?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          ad_enabled?: boolean;
          ad_layout?: "single" | "split";
          top_slot_enabled?: boolean;
          bottom_slot_enabled?: boolean;
          slide_interval_seconds?: number;
          top_slides?: Json;
          bottom_slides?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      line_account_links: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          line_user_id: string;
          status: "active" | "unlinked";
          linked_at: string;
          unlinked_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          user_id: string;
          line_user_id: string;
          status?: "active" | "unlinked";
          linked_at?: string;
          unlinked_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          user_id?: string;
          line_user_id?: string;
          status?: "active" | "unlinked";
          linked_at?: string;
          unlinked_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      line_account_link_sessions: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          nonce_hash: string;
          expires_at: string;
          consumed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          user_id: string;
          nonce_hash: string;
          expires_at: string;
          consumed_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          user_id?: string;
          nonce_hash?: string;
          expires_at?: string;
          consumed_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      line_notification_targets: {
        Row: {
          id: string;
          organization_id: string;
          target_type: "group" | "room";
          target_id: string;
          status: "active" | "unlinked";
          linked_by: string;
          linked_at: string;
          unlinked_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          target_type: "group" | "room";
          target_id: string;
          status?: "active" | "unlinked";
          linked_by: string;
          linked_at?: string;
          unlinked_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          target_type?: "group" | "room";
          target_id?: string;
          status?: "active" | "unlinked";
          linked_by?: string;
          linked_at?: string;
          unlinked_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      notification_targets: {
        Row: {
          id: string;
          organization_id: string;
          channel: "telegram";
          telegram_chat_id: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          channel?: "telegram";
          telegram_chat_id: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          channel?: "telegram";
          telegram_chat_id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      device_push_tokens: {
        Row: {
          id: string;
          user_id: string;
          organization_id: string;
          store_id: string | null;
          platform: "android" | "ios";
          token: string;
          app_version: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          organization_id: string;
          store_id?: string | null;
          platform: "android" | "ios";
          token: string;
          app_version?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          organization_id?: string;
          store_id?: string | null;
          platform?: "android" | "ios";
          token?: string;
          app_version?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      notification_settings: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          notification_type: "payment" | "new_table" | "new_pos_order" | "new_qr_order" | "new_buffet_order" | "kitchen_order" | "buffet_expiring" | "stock_alert" | "order_cancelled" | "approval" | "service_request" | "attendance_clock_in" | "attendance_clock_out" | "test";
          channel: "line" | "telegram" | "push";
          enabled: boolean;
          destination: "owner" | "group" | "all";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          notification_type: "payment" | "new_table" | "new_pos_order" | "new_qr_order" | "new_buffet_order" | "kitchen_order" | "buffet_expiring" | "stock_alert" | "order_cancelled" | "approval" | "service_request" | "attendance_clock_in" | "attendance_clock_out" | "test";
          channel: "line" | "telegram" | "push";
          enabled?: boolean;
          destination?: "owner" | "group" | "all";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          notification_type?: "payment" | "new_table" | "new_pos_order" | "new_qr_order" | "new_buffet_order" | "kitchen_order" | "buffet_expiring" | "stock_alert" | "order_cancelled" | "approval" | "service_request" | "attendance_clock_in" | "attendance_clock_out" | "test";
          channel?: "line" | "telegram" | "push";
          enabled?: boolean;
          destination?: "owner" | "group" | "all";
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      notification_templates: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          notification_type: "payment" | "new_table" | "new_pos_order" | "new_qr_order" | "new_buffet_order" | "kitchen_order" | "buffet_expiring" | "stock_alert" | "order_cancelled" | "approval" | "service_request" | "attendance_clock_in" | "attendance_clock_out" | "test";
          title: string | null;
          message: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          notification_type: "payment" | "new_table" | "new_pos_order" | "new_qr_order" | "new_buffet_order" | "kitchen_order" | "buffet_expiring" | "stock_alert" | "order_cancelled" | "approval" | "service_request" | "attendance_clock_in" | "attendance_clock_out" | "test";
          title?: string | null;
          message?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          notification_type?: "payment" | "new_table" | "new_pos_order" | "new_qr_order" | "new_buffet_order" | "kitchen_order" | "buffet_expiring" | "stock_alert" | "order_cancelled" | "approval" | "service_request" | "attendance_clock_in" | "attendance_clock_out" | "test";
          title?: string | null;
          message?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      printers: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          name: string;
          type: "browser" | "usb" | "bluetooth" | "ip" | "escpos";
          is_default: boolean;
          ip_address: string | null;
          port: number | null;
          usb_vendor_id: string | null;
          usb_product_id: string | null;
          bluetooth_device_id: string | null;
          hub_bluetooth_port: string | null;
          hub_usb_enabled: boolean;
          hub_usb_name: string | null;
          feed_lines: number | null;
          ticket_copies: number | null;
          /** v3 — identity ที่เสถียรของเครื่องพิมพ์ USB ที่เคยพิมพ์สำเร็จ */
          hub_usb_identity: Json | null;
          hub_usb_binding_policy: "auto_single" | "confirm_multi" | "manual";
          paper_width: "58mm" | "80mm";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          name: string;
          type: "browser" | "usb" | "bluetooth" | "ip" | "escpos";
          is_default?: boolean;
          ip_address?: string | null;
          port?: number | null;
          usb_vendor_id?: string | null;
          usb_product_id?: string | null;
          bluetooth_device_id?: string | null;
          hub_bluetooth_port?: string | null;
          hub_usb_enabled?: boolean;
          hub_usb_name?: string | null;
          feed_lines?: number | null;
          ticket_copies?: number | null;
          hub_usb_identity?: Json | null;
          hub_usb_binding_policy?: "auto_single" | "confirm_multi" | "manual";
          paper_width?: "58mm" | "80mm";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          name?: string;
          type?: "browser" | "usb" | "bluetooth" | "ip" | "escpos";
          is_default?: boolean;
          ip_address?: string | null;
          port?: number | null;
          usb_vendor_id?: string | null;
          usb_product_id?: string | null;
          bluetooth_device_id?: string | null;
          hub_bluetooth_port?: string | null;
          hub_usb_enabled?: boolean;
          hub_usb_name?: string | null;
          feed_lines?: number | null;
          ticket_copies?: number | null;
          hub_usb_identity?: Json | null;
          hub_usb_binding_policy?: "auto_single" | "confirm_multi" | "manual";
          paper_width?: "58mm" | "80mm";
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      unified_pos_operation_receipts: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          operation_type: string;
          operation_key: string;
          request_hash: string;
          result: Json | null;
          targets: Json | null;
          payload: Json | null;
          is_financial: boolean;
          payload_expires_at: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          operation_type: string;
          operation_key: string;
          request_hash: string;
          result?: Json | null;
          targets?: Json | null;
          payload?: Json | null;
          is_financial?: boolean;
          payload_expires_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          operation_type?: string;
          operation_key?: string;
          request_hash?: string;
          result?: Json | null;
          targets?: Json | null;
          payload?: Json | null;
          is_financial?: boolean;
          payload_expires_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      loyalty_claim_codes: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          order_id: string;
          code: string;
          points: number;
          expires_at: string;
          claimed_at: string | null;
          claimed_by_customer_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          order_id: string;
          code: string;
          points: number;
          expires_at: string;
          claimed_at?: string | null;
          claimed_by_customer_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          order_id?: string;
          code?: string;
          points?: number;
          expires_at?: string;
          claimed_at?: string | null;
          claimed_by_customer_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      system_event_logs: {
        Row: {
          id: string;
          occurred_at: string;
          occurred_on: string;
          level: "error" | "warn" | "info";
          source: string;
          action: string;
          message: string;
          error_code: string | null;
          organization_id: string | null;
          store_id: string | null;
          actor_user_id: string | null;
          request_id: string | null;
          duration_ms: number | null;
          context: Json | null;
          fingerprint: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          occurred_at?: string;
          level: "error" | "warn" | "info";
          source: string;
          action: string;
          message: string;
          error_code?: string | null;
          organization_id?: string | null;
          store_id?: string | null;
          actor_user_id?: string | null;
          request_id?: string | null;
          duration_ms?: number | null;
          context?: Json | null;
          fingerprint: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          occurred_at?: string;
          level?: "error" | "warn" | "info";
          source?: string;
          action?: string;
          message?: string;
          error_code?: string | null;
          organization_id?: string | null;
          store_id?: string | null;
          actor_user_id?: string | null;
          request_id?: string | null;
          duration_ms?: number | null;
          context?: Json | null;
          fingerprint?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      voice_aliases: {
        Row: {
          id: string;
          organization_id: string;
          store_id: string;
          alias_text: string;
          intent_type: string;
          slots: Json | null;
          is_active: boolean;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          store_id: string;
          alias_text: string;
          intent_type: string;
          slots?: Json | null;
          is_active?: boolean;
          created_by: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          organization_id?: string;
          store_id?: string;
          alias_text?: string;
          intent_type?: string;
          slots?: Json | null;
          is_active?: boolean;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      save_reviewed_menu_scan: {
        Args: {
          p_organization_id: string
          p_store_id: string
          p_actor_user_id: string
          p_items: Json
          p_pos: boolean
          p_qr: boolean
          p_delivery: boolean
          p_station_id: string | null
        }
        Returns: Json
      }
      import_quick_start_menu: {
        Args: {
          p_organization_id: string
          p_store_id: string
          p_actor_user_id: string
          p_template_id: string
          p_version: number
          p_items: Json
        }
        Returns: Json
      }
      get_floor_plan_editor: {
        Args: { p_store_id: string };
        Returns: Json;
      };
      save_floor_plan_draft: {
        Args: { p_store_id: string; p_actor_user_id: string; p_expected_draft_revision: number; p_plan: Json };
        Returns: Json;
      };
      publish_floor_plan: {
        Args: { p_store_id: string; p_actor_user_id: string; p_expected_draft_revision: number; p_expected_published_revision: number };
        Returns: Json;
      };

      request_leave: {
        Args: {
          p_store_id: string;
          p_type: string;
          p_from: string;
          p_to: string;
          p_reason: string | null;
          p_image_path: string | null;
        };
        Returns: string;
      };
      decide_leave_request: {
        Args: { p_request_id: string; p_action: string; p_note: string | null };
        Returns: Database["public"]["Tables"]["leave_requests"]["Row"];
      };
      request_attendance_backdate: {
        Args: {
          p_store_id: string;
          p_record_id: string | null;
          p_date: string | null;
          p_clock_in_at: string | null;
          p_clock_out_at: string;
          p_note: string | null;
        };
        Returns: string;
      };
      decide_attendance_backdate: {
        Args: { p_request_id: string; p_action: string; p_note: string | null };
        Returns: Database["public"]["Tables"]["attendance_backdate_requests"]["Row"];
      };
      settle_platform_billing_order: {
        Args: { p_order_id: string; p_method: string; p_ref: string; p_amount: number };
        Returns: Json;
      };
      reject_qr_order: {
        Args: { p_store_id: string; p_order_id: string; p_reason?: string | null };
        Returns: number;
      };
      ensure_table_auto_ticket: {
        Args: {
          p_ticket_id: string;
          p_organization_id: string;
          p_store_id: string;
          p_table_id: string;
          p_ticket_number: string;
          p_label: string;
          p_table_number: string;
          p_cart: Json;
        };
        Returns: Database["public"]["Tables"]["pos_saved_tickets"]["Row"][];
      };
      consolidate_table_bill: {
        Args: {
          p_store_id: string;
          p_table_id: string;
          p_table_bill_key: string;
          p_order_number: string;
          p_pos_order_id?: string | null;
          p_ticket_id?: string | null;
          p_ticket_updated_at?: string | null;
        };
        Returns: string;
      };
      qr_menu_pool_availability: {
        Args: { p_store_id: string };
        Returns: { variant_id: string; sellable_units: number }[];
      };

      /** v3 — เคลมงานพิมพ์แบบ atomic (FOR UPDATE SKIP LOCKED) */
      claim_print_jobs: {
        Args: {
          p_store_id: string;
          p_limit?: number;
          p_lease_seconds?: number;
          p_agent_version?: string | null;
        };
        Returns: {
          id: string;
          target_kind: string;
          target_host: string | null;
          target_port: number;
          target_device: string | null;
          payload_b64: string;
          claim_token: string | null;
          attempts: number;
        }[];
      };
      /** v3 — ปิดงานที่รอคิวนานเกินเพดานให้เป็น failed (ไม่พิมพ์ใบเสร็จข้ามวัน) */
      expire_old_print_jobs: {
        Args: { p_store_id: string };
        Returns: number;
      };
      /** v3 — เที่ยงคืนล่าสุดตามเวลาของร้าน (เส้นแบ่งวันของคิวงานพิมพ์) */
      store_day_start: {
        Args: { p_store_id: string };
        Returns: string;
      };
      /** v3 — ปิดงานที่ lease หมดโดยไม่มี ack ให้เป็น unknown (lazy reconciliation) */
      reconcile_stale_print_jobs: {
        Args: { p_store_id: string };
        Returns: number;
      };

      record_device_profile_success: {
        Args: {
          p_platform: string;
          p_printer_model: string;
          p_channel: string;
        };
        Returns: undefined;
      };
      add_ai_credit: {
        Args: {
          p_organization_id: string;
          p_tokens: number;
        };
        Returns: number;
      };
      reserve_ai_quota: {
        Args: {
          p_organization_id: string;
          p_request_id: string;
          p_feature: string;
          p_max_tokens: number;
          p_monthly_budget: number;
        };
        Returns: Json;
      };
      adjust_stock_pool: {
        Args: {
          p_pool_id: string;
          p_mode: string;
          p_quantity: number;
          p_reason?: string | null;
        };
        Returns: Database["public"]["Tables"]["stock_pools"]["Row"];
      };
      create_stock_pool_and_link_variant: {
        Args: {
          p_variant_id: string;
          p_store_id: string;
          p_name: string;
          p_unit_label: string;
          p_low_stock_threshold: number;
          p_consumption_quantity: number;
        };
        Returns: Database["public"]["Tables"]["stock_pools"]["Row"];
      };
      link_variant_to_stock_pool: {
        Args: {
          p_variant_id: string;
          p_pool_id: string;
          p_store_id: string;
          p_consumption_quantity: number;
        };
        Returns: Database["public"]["Tables"]["variant_stock_links"]["Row"];
      };
      link_variant_to_source_variant: {
        Args: {
          p_target_variant_id: string;
          p_source_variant_id: string;
          p_consumption_quantity: number;
        };
        Returns: string;
      };
      remove_variant_from_stock: {
        Args: { p_variant_id: string };
        Returns: undefined;
      };
      adjust_customer_loyalty_points: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_customer_id: string;
          p_points_delta: number;
          p_reason?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: string;
      };
      auth_user_organization_ids: { Args: Record<string, never>; Returns: string[] };
      auth_user_store_ids: { Args: Record<string, never>; Returns: string[] };
      auth_user_role_in_org: { Args: { org_id: string; min_role: string }; Returns: boolean };
      auth_user_role_in_store: { Args: { org_id: string; target_store_id: string; min_role: string }; Returns: boolean };
      begin_billing_event_processing: {
        Args: {
          p_stripe_event_id: string;
          p_event_type: string;
          p_processing_attempt_id: string;
          p_stale_after?: string;
        };
        Returns: string;
      };
      change_pos_order_payment_method: {
        Args: {
          p_store_id: string;
          p_order_id: string;
          p_method: string;
          p_actor_user_id: string;
          p_reason?: string | null;
          p_received_amount?: number | null;
          p_change_amount?: number | null;
          p_reference?: string | null;
        };
        Returns: string;
      };
      close_pos_order_payment: {
        Args: {
          p_order_id: string;
          p_store_id: string;
          p_processed_by_user_id: string;
          p_method: string;
          p_amount: number;
          p_received_amount?: number | null;
          p_change_amount?: number | null;
          p_reference?: string | null;
        };
        Returns: string;
      };
      open_cash_session: {
        Args: {
          p_store_id: string;
          p_opening_float: number;
          p_note?: string | null;
        };
        Returns: string;
      };
      close_cash_session: {
        Args: {
          p_session_id: string;
          p_store_id: string;
          p_closing_count: number;
          p_note?: string | null;
        };
        Returns: Database["public"]["Tables"]["cash_sessions"]["Row"];
      };
      create_buffet_session_with_table: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_table_id?: string | null;
          p_package_name: string;
          p_price_per_guest: number;
          p_guest_count: number;
        };
        Returns: Database["public"]["Tables"]["buffet_sessions"]["Row"];
      };
      close_buffet_session_with_table: {
        Args: {
          p_session_id: string;
          p_store_id: string;
        };
        Returns: Database["public"]["Tables"]["buffet_sessions"]["Row"];
      };
      upsert_line_notification_target: {
        Args: {
          p_organization_id: string;
          p_linked_by: string;
          p_target_type: "group" | "room";
          p_target_id: string;
        };
        Returns: string;
      };
      create_pos_order_with_items: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_order_number: string;
          p_table_id?: string | null;
          p_table_number?: string | null;
          p_cashier_id?: string | null;
          p_subtotal?: number;
          p_discount?: number;
          p_discount_note?: string | null;
          p_total?: number;
          p_note?: string | null;
          p_items?: Json;
        };
        Returns: string;
      };
      create_pos_order_with_customer_rewards: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_order_number: string;
          p_table_id?: string | null;
          p_table_number?: string | null;
          p_cashier_id?: string | null;
          p_customer_id?: string | null;
          p_coupon_id?: string | null;
          p_coupon_discount_amount?: number;
          p_subtotal?: number;
          p_discount?: number;
          p_discount_note?: string | null;
          p_total?: number;
          p_note?: string | null;
          p_items?: Json;
          p_idempotency_key?: string | null;
        };
        Returns: string;
      };
      create_grocery_pos_order_with_rewards: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_order_number: string;
          p_cashier_id?: string | null;
          p_customer_id?: string | null;
          p_coupon_id?: string | null;
          p_coupon_discount_amount?: number;
          p_subtotal?: number;
          p_discount?: number;
          p_discount_note?: string | null;
          p_total?: number;
          p_note?: string | null;
          p_items?: Json;
          p_idempotency_key?: string | null;
        };
        Returns: string;
      };
      close_grocery_pos_order_payment_with_rewards: {
        Args: {
          p_order_id: string;
          p_store_id: string;
          p_processed_by_user_id: string;
          p_method: string;
          p_amount: number;
          p_received_amount?: number | null;
          p_change_amount?: number | null;
          p_reference?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: string;
      };
      void_grocery_pos_order_with_rewards: {
        Args: {
          p_order_id: string;
          p_store_id: string;
          p_voided_by_user_id: string;
          p_reason?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: string;
      };
      replay_grocery_pos_create_order_with_sync: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_device_key: string;
          p_catalog_version: string;
          p_operation_payload: Json;
          p_order_number: string;
          p_cashier_id?: string | null;
          p_customer_id?: string | null;
          p_coupon_id?: string | null;
          p_coupon_discount_amount?: number;
          p_subtotal?: number;
          p_discount?: number;
          p_discount_note?: string | null;
          p_total?: number;
          p_note?: string | null;
          p_items?: Json;
          p_idempotency_key?: string | null;
        };
        Returns: string;
      };
      record_grocery_pos_sync_conflict: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_device_key: string;
          p_catalog_version: string;
          p_operation_payload: Json;
          p_idempotency_key: string;
          p_error_message?: string | null;
        };
        Returns: string;
      };
      submit_employee_self_info_request: {
        Args: { p_store_id: string; p_changes: Json }
        Returns: string
      }
      cancel_employee_self_info_request: {
        Args: { p_request_id: string }
        Returns: undefined
      }
      review_employee_self_info_request: {
        Args: { p_request_id: string; p_approve: boolean; p_note?: string | null }
        Returns: undefined
      }
      costing_save_menu: {
        Args: {
          p_product_id: string;
          p_lines: Json;
          p_packaging_cost: number;
          p_target_food_cost_pct: number | null;
        };
        Returns: undefined;
      };
      costing_save_option_lines: {
        Args: {
          p_option_id: string;
          p_lines: Json;
          p_apply_same_name: boolean;
          p_merge?: boolean;
        };
        Returns: number;
      };
      redeem_loyalty_reward: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_customer_id: string;
          p_reward_id: string;
          p_idempotency_key: string;
        };
        Returns: Json;
      };
      create_qr_order_with_items: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_table_id: string;
          p_order_number: string;
          p_subtotal: number;
          p_items?: Json;
        };
        Returns: string;
      };
      create_qr_order_with_items_v2: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_table_id: string;
          p_order_number: string;
          p_operation_key: string;
          p_request_hash: string;
          p_subtotal: number;
          p_items?: Json;
        };
        Returns: Json;
      };
      unified_pos_update_item_fulfillment: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_order_id: string;
          p_item_id: string;
          p_expected_fulfillment_version: number;
          p_target_fulfillment_status: string;
          p_operation_key: string;
          p_request_hash: string;
          p_actor_user_id: string;
        };
        Returns: Json;
      };
      unified_pos_cancel_table_order: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_table_id: string;
          p_order_id: string;
          p_operation_key: string;
          p_request_hash: string;
        };
        Returns: Json;
      };
      unified_pos_reject_order_item: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_order_id: string;
          p_item_id: string;
          p_operation_key: string;
          p_request_hash: string;
          p_actor_user_id: string;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      unified_pos_settle_table_order: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_table_id: string | null;
          p_mode: string;
          p_order_ids: Json | null;
          p_expected_revisions: Json;
          p_operation_key: string;
          p_request_hash: string;
          p_actor_user_id: string;
          p_method: string;
          p_amount: number;
          p_received_amount?: number | null;
          p_change_amount?: number | null;
          p_reference?: string | null;
        };
        Returns: Json;
      };
      add_items_to_table_v2: {
        Args: {
          p_organization_id: string;
          p_store_id: string;
          p_table_id: string;
          p_actor_user_id: string;
          p_order_number: string;
          p_operation_key: string;
          p_request_hash: string;
          p_subtotal: number;
          p_items?: Json;
        };
        Returns: Json;
      };
      cancel_qr_order_by_customer: {
        Args: { p_store_id: string; p_table_id: string; p_order_id: string };
        Returns: undefined;
      };
      void_qr_order_item: {
        Args: { p_store_id: string; p_order_id: string; p_item_id: string; p_reason?: string | null };
        Returns: undefined;
      };
      create_service_request: {
        Args: {
          p_store_id: string;
          p_table_id: string;
          p_type: string;
          p_note?: string | null;
        };
        Returns: string;
      };
      create_music_request: {
        Args: {
          p_store_id: string;
          p_table_id: string;
          p_session_id: string | null;
          p_song_title: string;
          p_artist_name?: string | null;
          p_requester_label?: string | null;
          p_note?: string | null;
        };
        Returns: string;
      };
      decide_music_request: {
        Args: {
          p_request_id: string;
          p_action: string;
        };
        Returns: undefined;
      };
      open_table_session: {
        Args: { p_store_id: string; p_table_id: string; p_minutes: number | null };
        Returns: string;
      };
      open_table_session_self: {
        Args: { p_store_id: string; p_table_id: string };
        Returns: string;
      };
      close_table_session: {
        Args: { p_store_id: string; p_table_id: string };
        Returns: undefined;
      };
      delete_pos_saved_ticket_and_close_table: {
        Args: { p_ticket_id: string; p_store_id: string };
        Returns: undefined;
      };
      claim_free_trial: {
        Args: {
          p_organization_id: string;
          p_user_id: string;
        };
        Returns: {
          ok: boolean;
          code: string;
          new_expiry: string | null;
        }[];
      };
      claim_premium_free_trial: {
        Args: {
          p_organization_id: string;
          p_user_id: string;
        };
        Returns: {
          ok: boolean;
          code: string;
          new_expiry: string | null;
        }[];
      };
      get_report_sales_summary: {
        Args: {
          p_store_id: string;
          p_date_from: string;
          p_date_to: string;
        };
        Returns: {
          order_count: number;
          revenue: number;
          avg_order_value: number;
          qr_order_count: number;
          pos_order_count: number;
          delivery_order_count: number;
          qr_revenue: number;
          pos_revenue: number;
          delivery_revenue: number;
        }[];
      };
      get_side_sales: {
        Args: { p_store_id: string; p_date_from: string; p_date_to: string };
        Returns: Json;
      };
      delete_pos_saved_ticket: {
        Args: { p_store_id: string; p_ticket_id: string; p_reason: string; p_close_table?: boolean };
        Returns: undefined;
      };
      finish_pos_saved_ticket: {
        Args: { p_store_id: string; p_ticket_id: string; p_order_id: string };
        Returns: undefined;
      };
      get_sales_insights: {
        Args: {
          p_store_id: string;
          p_date_from: string;
          p_date_to: string;
        };
        Returns: Json;
      };
      get_report_daily_sales: {
        Args: {
          p_store_id: string;
          p_date_from: string;
          p_date_to: string;
        };
        Returns: {
          date: string;
          order_count: number;
          revenue: number;
        }[];
      };
      create_loyalty_claim_code: {
        Args: {
          p_store_id: string;
          p_order_id: string;
        };
        Returns: Json;
      };
      claim_loyalty_points: {
        Args: {
          p_store_id: string;
          p_code: string;
          p_customer_id: string;
        };
        Returns: Json;
      };
      get_system_log_day_summary: {
        Args: { p_day: string };
        Returns: Json;
      };
      purge_old_system_event_logs: {
        Args: { p_keep_days?: number };
        Returns: number;
      };
      purge_expired_unified_pos_receipt_payloads: {
        Args: Record<string, never>;
        Returns: number;
      };
      get_loyalty_points_summary: {
        Args: {
          p_store_id: string;
          p_from: string;
          p_to: string;
        };
        Returns: {
          earned_points: number;
          redeemed_points: number;
          reversal_points: number;
          adjustment_points: number;
          net_points: number;
          earn_count: number;
          redeem_count: number;
          reversal_count: number;
          adjustment_count: number;
          entry_count: number;
          active_customer_count: number;
        }[];
      };
      get_loyalty_points_daily: {
        Args: {
          p_store_id: string;
          p_from: string;
          p_to: string;
          p_timezone?: string;
        };
        Returns: {
          date: string;
          earned_points: number;
          redeemed_points: number;
          reversal_points: number;
          adjustment_points: number;
          net_points: number;
          entry_count: number;
        }[];
      };
      get_loyalty_top_customers: {
        Args: {
          p_store_id: string;
          p_from: string;
          p_to: string;
          p_limit?: number;
        };
        Returns: {
          customer_id: string;
          customer_name: string;
          phone: string | null;
          earned_points: number;
          redeemed_points: number;
          net_points: number;
          entry_count: number;
          points_balance: number;
        }[];
      };
      get_loyalty_points_outstanding: {
        Args: { p_store_id: string };
        Returns: {
          outstanding_points: number;
          member_count: number;
          members_with_points: number;
        }[];
      };
    };
    Enums: Record<string, never>;
  };
}
