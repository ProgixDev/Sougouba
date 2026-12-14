export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      addresses: {
        Row: {
          city: string
          created_at: string
          delivery_notes: string | null
          door_code: string | null
          dropoff: string
          id: string
          is_default: boolean
          label: string
          lat: number
          lng: number
          postal_code: string
          profile_id: string
          street: string
          unit: string | null
        }
        Insert: {
          city: string
          created_at?: string
          delivery_notes?: string | null
          door_code?: string | null
          dropoff?: string
          id?: string
          is_default?: boolean
          label: string
          lat: number
          lng: number
          postal_code: string
          profile_id: string
          street: string
          unit?: string | null
        }
        Update: {
          city?: string
          created_at?: string
          delivery_notes?: string | null
          door_code?: string | null
          dropoff?: string
          id?: string
          is_default?: boolean
          label?: string
          lat?: number
          lng?: number
          postal_code?: string
          profile_id?: string
          street?: string
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "addresses_profile_id_profiles_id_fk"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_audit_log: {
        Row: {
          action: string
          actor_id: string | null
          actor_name: string
          changes: Json | null
          created_at: string
          id: string
          reason: string | null
          subject_id: string | null
          subject_label: string | null
          subject_type: Database["public"]["Enums"]["audit_subject"]
        }
        Insert: {
          action: string
          actor_id?: string | null
          actor_name: string
          changes?: Json | null
          created_at?: string
          id?: string
          reason?: string | null
          subject_id?: string | null
          subject_label?: string | null
          subject_type: Database["public"]["Enums"]["audit_subject"]
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_name?: string
          changes?: Json | null
          created_at?: string
          id?: string
          reason?: string | null
          subject_id?: string | null
          subject_label?: string | null
          subject_type?: Database["public"]["Enums"]["audit_subject"]
        }
        Relationships: [
          {
            foreignKeyName: "admin_audit_log_actor_id_profiles_id_fk"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_roles: {
        Row: {
          created_at: string
          description: string
          id: string
          is_system: boolean
          name: string
          permissions: string[]
          slug: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string
          id?: string
          is_system?: boolean
          name: string
          permissions?: string[]
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          is_system?: boolean
          name?: string
          permissions?: string[]
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          color_token: string
          icon: string
          id: string
          name_fr: string
          short_name_fr: string
          slug: string
        }
        Insert: {
          color_token: string
          icon: string
          id?: string
          name_fr: string
          short_name_fr: string
          slug: string
        }
        Update: {
          color_token?: string
          icon?: string
          id?: string
          name_fr?: string
          short_name_fr?: string
          slug?: string
        }
        Relationships: []
      }
      coupon_redemptions: {
        Row: {
          coupon_id: string
          customer_id: string
          id: string
          order_id: string
          redeemed_at: string
        }
        Insert: {
          coupon_id: string
          customer_id: string
          id?: string
          order_id: string
          redeemed_at?: string
        }
        Update: {
          coupon_id?: string
          customer_id?: string
          id?: string
          order_id?: string
          redeemed_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "coupon_redemptions_coupon_id_coupons_id_fk"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coupon_redemptions_customer_id_profiles_id_fk"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coupon_redemptions_order_id_orders_id_fk"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      coupons: {
        Row: {
          code: string
          created_at: string
          discount_type: Database["public"]["Enums"]["coupon_discount_type"]
          discount_value: number
          ends_at: string | null
          id: string
          starts_at: string | null
          usage_limit: number | null
          used_count: number
          vendor_id: string | null
        }
        Insert: {
          code: string
          created_at?: string
          discount_type: Database["public"]["Enums"]["coupon_discount_type"]
          discount_value: number
          ends_at?: string | null
          id?: string
          starts_at?: string | null
          usage_limit?: number | null
          used_count?: number
          vendor_id?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          discount_type?: Database["public"]["Enums"]["coupon_discount_type"]
          discount_value?: number
          ends_at?: string | null
          id?: string
          starts_at?: string | null
          usage_limit?: number | null
          used_count?: number
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "coupons_vendor_id_vendors_id_fk"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      courier_change_requests: {
        Row: {
          courier_id: string
          created_at: string
          full_name: string
          id: string
          id_document_path: string | null
          insurance_document_path: string | null
          insurance_expiry: string | null
          insurer_name: string | null
          licence_document_path: string | null
          licence_number: string | null
          note: string | null
          plate: string | null
          policy_number: string | null
          previous: Json
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["courier_change_status"]
          vehicle: Database["public"]["Enums"]["vehicle_type"]
        }
        Insert: {
          courier_id: string
          created_at?: string
          full_name: string
          id?: string
          id_document_path?: string | null
          insurance_document_path?: string | null
          insurance_expiry?: string | null
          insurer_name?: string | null
          licence_document_path?: string | null
          licence_number?: string | null
          note?: string | null
          plate?: string | null
          policy_number?: string | null
          previous: Json
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["courier_change_status"]
          vehicle: Database["public"]["Enums"]["vehicle_type"]
        }
        Update: {
          courier_id?: string
          created_at?: string
          full_name?: string
          id?: string
          id_document_path?: string | null
          insurance_document_path?: string | null
          insurance_expiry?: string | null
          insurer_name?: string | null
          licence_document_path?: string | null
          licence_number?: string | null
          note?: string | null
          plate?: string | null
          policy_number?: string | null
          previous?: Json
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["courier_change_status"]
          vehicle?: Database["public"]["Enums"]["vehicle_type"]
        }
        Relationships: [
          {
            foreignKeyName: "courier_change_requests_courier_id_fkey"
            columns: ["courier_id"]
            isOneToOne: false
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courier_change_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      courier_documents: {
        Row: {
          courier_id: string
          id_document_path: string | null
          insurance_document_path: string | null
          licence_document_path: string | null
          submitted_at: string
        }
        Insert: {
          courier_id: string
          id_document_path?: string | null
          insurance_document_path?: string | null
          licence_document_path?: string | null
          submitted_at?: string
        }
        Update: {
          courier_id?: string
          id_document_path?: string | null
          insurance_document_path?: string | null
          licence_document_path?: string | null
          submitted_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "courier_documents_courier_id_fkey"
            columns: ["courier_id"]
            isOneToOne: true
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
        ]
      }
      courier_insurance: {
        Row: {
          courier_id: string
          expired_notified_for: string | null
          expiry: string
          expiry_reminded_for: string | null
          insurer_name: string
          policy_number: string
        }
        Insert: {
          courier_id: string
          expired_notified_for?: string | null
          expiry: string
          expiry_reminded_for?: string | null
          insurer_name: string
          policy_number: string
        }
        Update: {
          courier_id?: string
          expired_notified_for?: string | null
          expiry?: string
          expiry_reminded_for?: string | null
          insurer_name?: string
          policy_number?: string
        }
        Relationships: [
          {
            foreignKeyName: "courier_insurance_courier_id_couriers_id_fk"
            columns: ["courier_id"]
            isOneToOne: true
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
        ]
      }
      courier_issue_messages: {
        Row: {
          author: Database["public"]["Enums"]["courier_issue_author"]
          author_id: string | null
          body: string
          created_at: string
          id: string
          order_id: string
        }
        Insert: {
          author: Database["public"]["Enums"]["courier_issue_author"]
          author_id?: string | null
          body: string
          created_at?: string
          id?: string
          order_id: string
        }
        Update: {
          author?: Database["public"]["Enums"]["courier_issue_author"]
          author_id?: string | null
          body?: string
          created_at?: string
          id?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "courier_issue_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courier_issue_messages_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "courier_issues"
            referencedColumns: ["order_id"]
          },
        ]
      }
      courier_issues: {
        Row: {
          automatic: boolean
          awaiting_courier: boolean
          resolution: string | null
          at: string
          message: string
          order_id: string
          reason: Database["public"]["Enums"]["courier_issue_reason"]
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["courier_issue_status"]
        }
        Insert: {
          automatic?: boolean
          awaiting_courier?: boolean
          resolution?: string | null
          at?: string
          message: string
          order_id: string
          reason: Database["public"]["Enums"]["courier_issue_reason"]
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["courier_issue_status"]
        }
        Update: {
          automatic?: boolean
          awaiting_courier?: boolean
          resolution?: string | null
          at?: string
          message?: string
          order_id?: string
          reason?: Database["public"]["Enums"]["courier_issue_reason"]
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["courier_issue_status"]
        }
        Relationships: [
          {
            foreignKeyName: "courier_issues_order_id_orders_id_fk"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courier_issues_resolved_by_profiles_id_fk"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      courier_locations: {
        Row: {
          courier_id: string
          heading: number | null
          id: number
          lat: number
          lng: number
          order_id: string | null
          recorded_at: string
        }
        Insert: {
          courier_id: string
          heading?: number | null
          id?: number
          lat: number
          lng: number
          order_id?: string | null
          recorded_at?: string
        }
        Update: {
          courier_id?: string
          heading?: number | null
          id?: number
          lat?: number
          lng?: number
          order_id?: string | null
          recorded_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "courier_locations_courier_id_couriers_id_fk"
            columns: ["courier_id"]
            isOneToOne: false
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "courier_locations_order_id_orders_id_fk"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      courier_payouts: {
        Row: {
          courier_id: string
          created_at: string
          status: string
          stripe_connect_account_id: string | null
          updated_at: string
        }
        Insert: {
          courier_id: string
          created_at?: string
          status?: string
          stripe_connect_account_id?: string | null
          updated_at?: string
        }
        Update: {
          courier_id?: string
          created_at?: string
          status?: string
          stripe_connect_account_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "courier_payouts_courier_id_couriers_id_fk"
            columns: ["courier_id"]
            isOneToOne: true
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
        ]
      }
      couriers: {
        Row: {
          base_lat: number
          base_lng: number
          city: string
          delivery_count: number
          full_name: string
          id: string
          is_online: boolean
          joined_at: string
          last_seen_at: string | null
          licence_number: string | null
          phone: string
          photo_url: string | null
          plate: string | null
          postal_code: string | null
          rating: number
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["courier_status"]
          status_reason: string | null
          user_id: string
          vehicle: Database["public"]["Enums"]["vehicle_type"]
        }
        Insert: {
          base_lat: number
          base_lng: number
          city: string
          delivery_count?: number
          full_name: string
          id?: string
          is_online?: boolean
          joined_at?: string
          last_seen_at?: string | null
          licence_number?: string | null
          phone: string
          photo_url?: string | null
          plate?: string | null
          postal_code?: string | null
          rating?: number
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["courier_status"]
          status_reason?: string | null
          user_id: string
          vehicle: Database["public"]["Enums"]["vehicle_type"]
        }
        Update: {
          base_lat?: number
          base_lng?: number
          city?: string
          delivery_count?: number
          full_name?: string
          id?: string
          is_online?: boolean
          joined_at?: string
          last_seen_at?: string | null
          licence_number?: string | null
          phone?: string
          photo_url?: string | null
          plate?: string | null
          postal_code?: string | null
          rating?: number
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["courier_status"]
          status_reason?: string | null
          user_id?: string
          vehicle?: Database["public"]["Enums"]["vehicle_type"]
        }
        Relationships: [
          {
            foreignKeyName: "couriers_reviewed_by_profiles_id_fk"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "couriers_user_id_profiles_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_proofs: {
        Row: {
          left_at_door: boolean
          at: string
          image_path: string | null
          method: Database["public"]["Enums"]["proof_method"]
          note: string | null
          order_id: string
        }
        Insert: {
          left_at_door?: boolean
          at: string
          image_path?: string | null
          method: Database["public"]["Enums"]["proof_method"]
          note?: string | null
          order_id: string
        }
        Update: {
          left_at_door?: boolean
          at?: string
          image_path?: string | null
          method?: Database["public"]["Enums"]["proof_method"]
          note?: string | null
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_proofs_order_id_order_deliveries_order_id_fk"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "order_deliveries"
            referencedColumns: ["order_id"]
          },
        ]
      }
      delivery_releases: {
        Row: {
          done_km: number | null
          paid_out_at: string | null
          pay_cad: number
          stripe_transfer_id: string | null
          accepted_at: string
          courier_id: string
          id: string
          note: string | null
          order_id: string
          picked_up_at: string | null
          reason: string
          released_at: string
        }
        Insert: {
          done_km?: number | null
          paid_out_at?: string | null
          pay_cad?: number
          stripe_transfer_id?: string | null
          accepted_at: string
          courier_id: string
          id?: string
          note?: string | null
          order_id: string
          picked_up_at?: string | null
          reason: string
          released_at?: string
        }
        Update: {
          done_km?: number | null
          paid_out_at?: string | null
          pay_cad?: number
          stripe_transfer_id?: string | null
          accepted_at?: string
          courier_id?: string
          id?: string
          note?: string | null
          order_id?: string
          picked_up_at?: string | null
          reason?: string
          released_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_releases_courier_id_fkey"
            columns: ["courier_id"]
            isOneToOne: false
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_releases_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      dispatch_offers: {
        Row: {
          courier_id: string
          distance_to_dropoff_km: number
          distance_to_pickup_km: number
          estimated_earnings_cad: number
          expires_at: string
          id: string
          offered_at: string
          order_id: string
          outcome: Database["public"]["Enums"]["dispatch_offer_outcome"] | null
          pickup_paid_km: number
          pickup_pay_cad: number
          vendor_id: string
        }
        Insert: {
          courier_id: string
          distance_to_dropoff_km: number
          distance_to_pickup_km: number
          estimated_earnings_cad: number
          expires_at: string
          id?: string
          offered_at?: string
          order_id: string
          outcome?: Database["public"]["Enums"]["dispatch_offer_outcome"] | null
          pickup_paid_km?: number
          pickup_pay_cad?: number
          vendor_id: string
        }
        Update: {
          courier_id?: string
          distance_to_dropoff_km?: number
          distance_to_pickup_km?: number
          estimated_earnings_cad?: number
          expires_at?: string
          id?: string
          offered_at?: string
          order_id?: string
          outcome?: Database["public"]["Enums"]["dispatch_offer_outcome"] | null
          pickup_paid_km?: number
          pickup_pay_cad?: number
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispatch_offers_courier_id_couriers_id_fk"
            columns: ["courier_id"]
            isOneToOne: false
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispatch_offers_order_id_orders_id_fk"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispatch_offers_vendor_id_vendors_id_fk"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_messages: {
        Row: {
          addressed_to: Database["public"]["Enums"]["dispute_author"] | null
          attachments: string[]
          author: Database["public"]["Enums"]["dispute_author"]
          author_id: string | null
          body: string
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["dispute_message_kind"]
          order_id: string
        }
        Insert: {
          addressed_to?: Database["public"]["Enums"]["dispute_author"] | null
          attachments?: string[]
          author: Database["public"]["Enums"]["dispute_author"]
          author_id?: string | null
          body: string
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["dispute_message_kind"]
          order_id: string
        }
        Update: {
          addressed_to?: Database["public"]["Enums"]["dispute_author"] | null
          attachments?: string[]
          author?: Database["public"]["Enums"]["dispute_author"]
          author_id?: string | null
          body?: string
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["dispute_message_kind"]
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_messages_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["order_id"]
          },
        ]
      }
      disputes: {
        Row: {
          answered_at: string | null
          merchant_reply: string | null
          message: string
          opened_at: string
          order_id: string
          reason: Database["public"]["Enums"]["dispute_reason"]
          refund_amount_cad: number | null
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["dispute_status"]
          waiting_on: Database["public"]["Enums"]["dispute_author"] | null
        }
        Insert: {
          answered_at?: string | null
          merchant_reply?: string | null
          message: string
          opened_at?: string
          order_id: string
          reason: Database["public"]["Enums"]["dispute_reason"]
          refund_amount_cad?: number | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["dispute_status"]
          waiting_on?: Database["public"]["Enums"]["dispute_author"] | null
        }
        Update: {
          answered_at?: string | null
          merchant_reply?: string | null
          message?: string
          opened_at?: string
          order_id?: string
          reason?: Database["public"]["Enums"]["dispute_reason"]
          refund_amount_cad?: number | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["dispute_status"]
          waiting_on?: Database["public"]["Enums"]["dispute_author"] | null
        }
        Relationships: [
          {
            foreignKeyName: "disputes_order_id_orders_id_fk"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "disputes_resolved_by_profiles_id_fk"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      email_verification_codes: {
        Row: {
          attempts: number
          code_hash: string
          email: string
          expires_at: string
          sent_at: string
        }
        Insert: {
          attempts?: number
          code_hash: string
          email: string
          expires_at: string
          sent_at?: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          email?: string
          expires_at?: string
          sent_at?: string
        }
        Relationships: []
      }
      favorite_products: {
        Row: {
          created_at: string
          product_id: string
          profile_id: string
        }
        Insert: {
          created_at?: string
          product_id: string
          profile_id: string
        }
        Update: {
          created_at?: string
          product_id?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "favorite_products_product_id_products_id_fk"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "favorite_products_profile_id_profiles_id_fk"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      favorite_vendors: {
        Row: {
          created_at: string
          profile_id: string
          vendor_id: string
        }
        Insert: {
          created_at?: string
          profile_id: string
          vendor_id: string
        }
        Update: {
          created_at?: string
          profile_id?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "favorite_vendors_profile_id_profiles_id_fk"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "favorite_vendors_vendor_id_vendors_id_fk"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_transactions: {
        Row: {
          created_at: string
          customer_id: string
          expires_at: string | null
          id: string
          order_id: string | null
          points: number
          reason: Database["public"]["Enums"]["loyalty_reason"]
        }
        Insert: {
          created_at?: string
          customer_id: string
          expires_at?: string | null
          id?: string
          order_id?: string | null
          points: number
          reason: Database["public"]["Enums"]["loyalty_reason"]
        }
        Update: {
          created_at?: string
          customer_id?: string
          expires_at?: string | null
          id?: string
          order_id?: string | null
          points?: number
          reason?: Database["public"]["Enums"]["loyalty_reason"]
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_transactions_customer_id_profiles_id_fk"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_transactions_order_id_orders_id_fk"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      merchant_adjustments: {
        Row: {
          amount_cad: number
          created_at: string
          id: string
          order_id: string | null
          payout_id: string | null
          reason: string
          vendor_id: string
        }
        Insert: {
          amount_cad: number
          created_at?: string
          id?: string
          order_id?: string | null
          payout_id?: string | null
          reason: string
          vendor_id: string
        }
        Update: {
          amount_cad?: number
          created_at?: string
          id?: string
          order_id?: string | null
          payout_id?: string | null
          reason?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "merchant_adjustments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "merchant_adjustments_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "merchant_payouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "merchant_adjustments_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      merchant_payouts: {
        Row: {
          actor_id: string | null
          adjustments_cad: number
          amount_cad: number
          created_at: string
          error: string | null
          id: string
          order_count: number
          paid_at: string | null
          reason: string | null
          status: string
          stripe_transfer_id: string | null
          trigger: string
          vendor_id: string
        }
        Insert: {
          actor_id?: string | null
          adjustments_cad?: number
          amount_cad?: number
          created_at?: string
          error?: string | null
          id?: string
          order_count?: number
          paid_at?: string | null
          reason?: string | null
          status?: string
          stripe_transfer_id?: string | null
          trigger: string
          vendor_id: string
        }
        Update: {
          actor_id?: string | null
          adjustments_cad?: number
          amount_cad?: number
          created_at?: string
          error?: string | null
          id?: string
          order_count?: number
          paid_at?: string | null
          reason?: string | null
          status?: string
          stripe_transfer_id?: string | null
          trigger?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "merchant_payouts_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "merchant_payouts_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      merchant_statements: {
        Row: {
          created_at: string
          emailed_at: string | null
          id: string
          lines: Json
          number: number
          period_end: string
          period_start: string
          totals: Json
          vendor_id: string
        }
        Insert: {
          created_at?: string
          emailed_at?: string | null
          id?: string
          lines: Json
          number?: number
          period_end: string
          period_start: string
          totals: Json
          vendor_id: string
        }
        Update: {
          created_at?: string
          emailed_at?: string | null
          id?: string
          lines?: Json
          number?: number
          period_end?: string
          period_start?: string
          totals?: Json
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "merchant_statements_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      merchant_subscriptions: {
        Row: {
          cancel_at: string | null
          created_at: string
          current_period_end: string | null
          free_reminders: number
          free_until: string | null
          past_due_since: string | null
          payouts_ready: boolean
          price_cad: number | null
          source: Database["public"]["Enums"]["subscription_source"]
          status: Database["public"]["Enums"]["subscription_status"]
          store_sandbox: boolean
          stripe_connect_account_id: string | null
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          updated_at: string
          vendor_id: string
        }
        Insert: {
          cancel_at?: string | null
          created_at?: string
          current_period_end?: string | null
          free_reminders?: number
          free_until?: string | null
          past_due_since?: string | null
          payouts_ready?: boolean
          price_cad?: number | null
          source?: Database["public"]["Enums"]["subscription_source"]
          status?: Database["public"]["Enums"]["subscription_status"]
          store_sandbox?: boolean
          stripe_connect_account_id?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          vendor_id: string
        }
        Update: {
          cancel_at?: string | null
          created_at?: string
          current_period_end?: string | null
          free_reminders?: number
          free_until?: string | null
          past_due_since?: string | null
          payouts_ready?: boolean
          price_cad?: number | null
          source?: Database["public"]["Enums"]["subscription_source"]
          status?: Database["public"]["Enums"]["subscription_status"]
          store_sandbox?: boolean
          stripe_connect_account_id?: string | null
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "merchant_subscriptions_vendor_id_vendors_id_fk"
            columns: ["vendor_id"]
            isOneToOne: true
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      order_deliveries: {
        Row: {
          handover_lat: number | null
          handover_lng: number | null
          handover_note: string | null
          handover_reason: string | null
          handover_requested_at: string | null
          customer_reported_at: string | null
          delivery_late_alerted_at: string | null
          delivery_late_reminded_at: string | null
          absent_wait_min: number | null
          absent_wait_started_at: string | null
          accepted_at: string
          courier_id: string
          delivered_at: string | null
          distance_km: number
          dropoff_eta_min: number
          earnings_cad: number
          late_reminded_at: string | null
          order_id: string
          paid_out_at: string | null
          picked_up_at: string | null
          pickup_distance_km: number | null
          pickup_eta_min: number
          pickup_paid_km: number
          pickup_pay_cad: number
          pin: string
          stripe_transfer_id: string | null
          tip_cad: number
        }
        Insert: {
          handover_lat?: number | null
          handover_lng?: number | null
          handover_note?: string | null
          handover_reason?: string | null
          handover_requested_at?: string | null
          customer_reported_at?: string | null
          delivery_late_alerted_at?: string | null
          delivery_late_reminded_at?: string | null
          absent_wait_min?: number | null
          absent_wait_started_at?: string | null
          accepted_at: string
          courier_id: string
          delivered_at?: string | null
          distance_km: number
          dropoff_eta_min: number
          earnings_cad: number
          late_reminded_at?: string | null
          order_id: string
          paid_out_at?: string | null
          picked_up_at?: string | null
          pickup_distance_km?: number | null
          pickup_eta_min: number
          pickup_paid_km?: number
          pickup_pay_cad?: number
          pin: string
          stripe_transfer_id?: string | null
          tip_cad?: number
        }
        Update: {
          handover_lat?: number | null
          handover_lng?: number | null
          handover_note?: string | null
          handover_reason?: string | null
          handover_requested_at?: string | null
          customer_reported_at?: string | null
          delivery_late_alerted_at?: string | null
          delivery_late_reminded_at?: string | null
          absent_wait_min?: number | null
          absent_wait_started_at?: string | null
          accepted_at?: string
          courier_id?: string
          delivered_at?: string | null
          distance_km?: number
          dropoff_eta_min?: number
          earnings_cad?: number
          late_reminded_at?: string | null
          order_id?: string
          paid_out_at?: string | null
          picked_up_at?: string | null
          pickup_distance_km?: number | null
          pickup_eta_min?: number
          pickup_paid_km?: number
          pickup_pay_cad?: number
          pin?: string
          stripe_transfer_id?: string | null
          tip_cad?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_deliveries_courier_id_couriers_id_fk"
            columns: ["courier_id"]
            isOneToOne: false
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_deliveries_order_id_orders_id_fk"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          id: string
          name: string
          order_id: string
          product_id: string
          qty: number
          unit_price_cad: number
        }
        Insert: {
          id?: string
          name: string
          order_id: string
          product_id: string
          qty: number
          unit_price_cad: number
        }
        Update: {
          id?: string
          name?: string
          order_id?: string
          product_id?: string
          qty?: number
          unit_price_cad?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_orders_id_fk"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_products_id_fk"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      order_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          order_id: string
          read_at: string | null
          sender_role: string
        }
        Insert: {
          body: string
          created_at?: string
          id?: string
          order_id: string
          read_at?: string | null
          sender_role: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          order_id?: string
          read_at?: string | null
          sender_role?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_messages_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_reviews: {
        Row: {
          comment: string | null
          comment_hidden_at: string | null
          courier_id: string | null
          courier_rating: number | null
          created_at: string
          customer_id: string
          moderated_by: string | null
          moderation_reason: string | null
          order_id: string
          removed_at: string | null
          vendor_id: string
          vendor_rating: number
        }
        Insert: {
          comment?: string | null
          comment_hidden_at?: string | null
          courier_id?: string | null
          courier_rating?: number | null
          created_at?: string
          customer_id: string
          moderated_by?: string | null
          moderation_reason?: string | null
          order_id: string
          removed_at?: string | null
          vendor_id: string
          vendor_rating: number
        }
        Update: {
          comment?: string | null
          comment_hidden_at?: string | null
          courier_id?: string | null
          courier_rating?: number | null
          created_at?: string
          customer_id?: string
          moderated_by?: string | null
          moderation_reason?: string | null
          order_id?: string
          removed_at?: string | null
          vendor_id?: string
          vendor_rating?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_reviews_courier_id_fkey"
            columns: ["courier_id"]
            isOneToOne: false
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_reviews_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_reviews_moderated_by_fkey"
            columns: ["moderated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_reviews_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_reviews_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      order_settlements: {
        Row: {
          sale_kept_at: string | null
          created_at: string
          order_id: string
          payout_id: string | null
          refund_cad: number
          share_cad: number
          vendor_id: string
        }
        Insert: {
          sale_kept_at?: string | null
          created_at?: string
          order_id: string
          payout_id?: string | null
          refund_cad?: number
          share_cad: number
          vendor_id: string
        }
        Update: {
          sale_kept_at?: string | null
          created_at?: string
          order_id?: string
          payout_id?: string | null
          refund_cad?: number
          share_cad?: number
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_settlements_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_settlements_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "merchant_payouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_settlements_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      order_status_history: {
        Row: {
          at: string
          id: string
          order_id: string
          status: Database["public"]["Enums"]["order_status"]
        }
        Insert: {
          at: string
          id?: string
          order_id: string
          status: Database["public"]["Enums"]["order_status"]
        }
        Update: {
          at?: string
          id?: string
          order_id?: string
          status?: Database["public"]["Enums"]["order_status"]
        }
        Relationships: [
          {
            foreignKeyName: "order_status_history_order_id_orders_id_fk"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          handover_at: string | null
          handover_courier_id: string | null
          handover_distance_km: number | null
          handover_duration_min: number | null
          handover_lat: number | null
          handover_lng: number | null
          cancel_note: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_id: string | null
          commission_cad: number | null
          commission_rate: number | null
          coupon_code: string | null
          coupon_discount_cad: number | null
          created_at: string
          customer_id: string
          customer_name: string | null
          delivery_address_city: string
          delivery_address_label: string
          delivery_address_lat: number
          delivery_address_lng: number
          delivery_address_postal_code: string
          delivery_address_street: string
          delivery_door_code: string | null
          delivery_dropoff: string
          delivery_fee_cad: number
          delivery_distance_km: number | null
          courier_fare_cad: number | null
          delivery_duration_min: number | null
          delivery_notes: string | null
          delivery_unit: string | null
          gst_cad: number
          id: string
          merchant_paid_cad: number | null
          no_courier_alerted_at: string | null
          points_discount_cad: number | null
          points_redeemed: number | null
          qst_cad: number
          receipt_emailed_at: string | null
          receipt_number: number
          refund_amount_cad: number | null
          refund_reason: string | null
          refunded_at: string | null
          shop_reminded_at: string | null
          status: Database["public"]["Enums"]["order_status"]
          stripe_payment_intent_id: string | null
          stripe_refund_id: string | null
          subtotal_cad: number
          total_cad: number
          vendor_id: string
        }
        Insert: {
          handover_at?: string | null
          handover_courier_id?: string | null
          handover_distance_km?: number | null
          handover_duration_min?: number | null
          handover_lat?: number | null
          handover_lng?: number | null
          cancel_note?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_id?: string | null
          commission_cad?: number | null
          commission_rate?: number | null
          coupon_code?: string | null
          coupon_discount_cad?: number | null
          created_at?: string
          customer_id: string
          customer_name?: string | null
          delivery_address_city: string
          delivery_address_label: string
          delivery_address_lat: number
          delivery_address_lng: number
          delivery_address_postal_code: string
          delivery_address_street: string
          delivery_door_code?: string | null
          delivery_dropoff?: string
          delivery_fee_cad: number
          delivery_distance_km: number | null
          courier_fare_cad?: number | null
          delivery_duration_min: number | null
          delivery_notes?: string | null
          delivery_unit?: string | null
          gst_cad: number
          id?: string
          merchant_paid_cad?: number | null
          no_courier_alerted_at?: string | null
          points_discount_cad?: number | null
          points_redeemed?: number | null
          qst_cad: number
          receipt_emailed_at?: string | null
          receipt_number?: number
          refund_amount_cad?: number | null
          refund_reason?: string | null
          refunded_at?: string | null
          shop_reminded_at?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          stripe_payment_intent_id?: string | null
          stripe_refund_id?: string | null
          subtotal_cad: number
          total_cad: number
          vendor_id: string
        }
        Update: {
          handover_at?: string | null
          handover_courier_id?: string | null
          handover_distance_km?: number | null
          handover_duration_min?: number | null
          handover_lat?: number | null
          handover_lng?: number | null
          cancel_note?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_id?: string | null
          commission_cad?: number | null
          commission_rate?: number | null
          coupon_code?: string | null
          coupon_discount_cad?: number | null
          created_at?: string
          customer_id?: string
          customer_name?: string | null
          delivery_address_city?: string
          delivery_address_label?: string
          delivery_address_lat?: number
          delivery_address_lng?: number
          delivery_address_postal_code?: string
          delivery_address_street?: string
          delivery_door_code?: string | null
          delivery_dropoff?: string
          delivery_fee_cad?: number
          delivery_distance_km?: number | null
          courier_fare_cad?: number | null
          delivery_duration_min?: number | null
          delivery_notes?: string | null
          delivery_unit?: string | null
          gst_cad?: number
          id?: string
          merchant_paid_cad?: number | null
          no_courier_alerted_at?: string | null
          points_discount_cad?: number | null
          points_redeemed?: number | null
          qst_cad?: number
          receipt_emailed_at?: string | null
          receipt_number?: number
          refund_amount_cad?: number | null
          refund_reason?: string | null
          refunded_at?: string | null
          shop_reminded_at?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          stripe_payment_intent_id?: string | null
          stripe_refund_id?: string | null
          subtotal_cad?: number
          total_cad?: number
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_customer_id_profiles_id_fk"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_vendor_id_vendors_id_fk"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      payout_attempts: {
        Row: {
          amount_cad: number
          courier_id: string
          created_at: string
          error: string | null
          id: string
          reason: string | null
          run_count: number
          run_id: string
          status: string
          stripe_transfer_id: string | null
        }
        Insert: {
          amount_cad: number
          courier_id: string
          created_at?: string
          error?: string | null
          id?: string
          reason?: string | null
          run_count: number
          run_id: string
          status: string
          stripe_transfer_id?: string | null
        }
        Update: {
          amount_cad?: number
          courier_id?: string
          created_at?: string
          error?: string | null
          id?: string
          reason?: string | null
          run_count?: number
          run_id?: string
          status?: string
          stripe_transfer_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payout_attempts_courier_id_fkey"
            columns: ["courier_id"]
            isOneToOne: false
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payout_attempts_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "payout_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      payout_runs: {
        Row: {
          actor_id: string | null
          error: string | null
          failed_count: number
          finished_at: string | null
          id: string
          paid_cad: number
          paid_count: number
          skipped_count: number
          started_at: string
          status: string
          trigger: string
        }
        Insert: {
          actor_id?: string | null
          error?: string | null
          failed_count?: number
          finished_at?: string | null
          id?: string
          paid_cad?: number
          paid_count?: number
          skipped_count?: number
          started_at?: string
          status?: string
          trigger: string
        }
        Update: {
          actor_id?: string | null
          error?: string | null
          failed_count?: number
          finished_at?: string | null
          id?: string
          paid_cad?: number
          paid_count?: number
          skipped_count?: number
          started_at?: string
          status?: string
          trigger?: string
        }
        Relationships: [
          {
            foreignKeyName: "payout_runs_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_settings: {
        Row: {
          served_cities: Json
          served_provinces: string[]
          delivery_late_alert_min: number
          delivery_late_remind_min: number
          customer_absent_wait_min: number
          commission_rate: number
          courier_late_release_min: number
          courier_base_fare_cad: number
          courier_per_km_cad: number
          courier_per_min_cad: number
          courier_pickup_max_km: number
          delivery_fee_mode: string
          delivery_fee_tiers: Json
          payout_time: string
          payout_time_zone: string
          payout_weekday: number
          payouts_last_run_at: string | null
          courier_late_remind_min: number
          courier_location_retention_days: number
          delivery_proof_retention_days: number
          double_points_active: boolean
          double_points_ends_at: string | null
          double_points_starts_at: string | null
          id: number
          max_redemption_share: number
          monthly_subscription_cad: number
          no_courier_alert_min: number
          no_courier_cancel_min: number
          payout_account_required: boolean
          points_expiry_months: number
          points_per_cad: number
          points_per_cad_redeemed: number
          referral_min_first_order_cad: number
          referral_reward_points: number
          shop_confirm_cancel_min: number
          shop_confirm_remind_min: number
          subscription_grace_days: number
          subscription_required: boolean
          subscription_trial_days: number
          updated_at: string
        }
        Insert: {
          served_cities?: Json
          served_provinces?: string[]
          delivery_late_alert_min?: number
          delivery_late_remind_min?: number
          customer_absent_wait_min?: number
          commission_rate?: number
          courier_late_release_min?: number
          courier_base_fare_cad?: number
          courier_per_km_cad?: number
          courier_per_min_cad?: number
          courier_pickup_max_km?: number
          delivery_fee_mode?: string
          delivery_fee_tiers?: Json
          payout_time?: string
          payout_time_zone?: string
          payout_weekday?: number
          payouts_last_run_at?: string | null
          courier_late_remind_min?: number
          courier_location_retention_days?: number
          delivery_proof_retention_days?: number
          double_points_active?: boolean
          double_points_ends_at?: string | null
          double_points_starts_at?: string | null
          id?: number
          max_redemption_share?: number
          monthly_subscription_cad?: number
          no_courier_alert_min?: number
          no_courier_cancel_min?: number
          payout_account_required?: boolean
          points_expiry_months?: number
          points_per_cad?: number
          points_per_cad_redeemed?: number
          referral_min_first_order_cad?: number
          referral_reward_points?: number
          shop_confirm_cancel_min?: number
          shop_confirm_remind_min?: number
          subscription_grace_days?: number
          subscription_required?: boolean
          subscription_trial_days?: number
          updated_at?: string
        }
        Update: {
          served_cities?: Json
          served_provinces?: string[]
          delivery_late_alert_min?: number
          delivery_late_remind_min?: number
          customer_absent_wait_min?: number
          commission_rate?: number
          courier_late_release_min?: number
          courier_base_fare_cad?: number
          courier_per_km_cad?: number
          courier_per_min_cad?: number
          courier_pickup_max_km?: number
          delivery_fee_mode?: string
          delivery_fee_tiers?: Json
          payout_time?: string
          payout_time_zone?: string
          payout_weekday?: number
          payouts_last_run_at?: string | null
          courier_late_remind_min?: number
          courier_location_retention_days?: number
          delivery_proof_retention_days?: number
          double_points_active?: boolean
          double_points_ends_at?: string | null
          double_points_starts_at?: string | null
          id?: number
          max_redemption_share?: number
          monthly_subscription_cad?: number
          no_courier_alert_min?: number
          no_courier_cancel_min?: number
          payout_account_required?: boolean
          points_expiry_months?: number
          points_per_cad?: number
          points_per_cad_redeemed?: number
          referral_min_first_order_cad?: number
          referral_reward_points?: number
          shop_confirm_cancel_min?: number
          shop_confirm_remind_min?: number
          subscription_grace_days?: number
          subscription_required?: boolean
          subscription_trial_days?: number
          updated_at?: string
        }
        Relationships: []
      }
      products: {
        Row: {
          category_id: string
          compare_at_price_cad: number | null
          created_at: string
          description: string
          hidden_at: string | null
          hidden_by: string | null
          hidden_reason: string | null
          id: string
          image_url: string | null
          is_available: boolean
          name: string
          nutrition_calories: number | null
          nutrition_fat_g: number | null
          nutrition_protein_g: number | null
          nutrition_weight_g: number | null
          price_cad: number
          search_doc: string | null
          section_id: string
          stock_qty: number
          tags: string[]
          updated_at: string
          vendor_id: string
        }
        Insert: {
          category_id: string
          compare_at_price_cad?: number | null
          created_at?: string
          description: string
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: string
          image_url?: string | null
          is_available?: boolean
          name: string
          nutrition_calories?: number | null
          nutrition_fat_g?: number | null
          nutrition_protein_g?: number | null
          nutrition_weight_g?: number | null
          price_cad: number
          search_doc?: string | null
          section_id: string
          stock_qty?: number
          tags?: string[]
          updated_at?: string
          vendor_id: string
        }
        Update: {
          category_id?: string
          compare_at_price_cad?: number | null
          created_at?: string
          description?: string
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: string
          image_url?: string | null
          is_available?: boolean
          name?: string
          nutrition_calories?: number | null
          nutrition_fat_g?: number | null
          nutrition_protein_g?: number | null
          nutrition_weight_g?: number | null
          price_cad?: number
          search_doc?: string | null
          section_id?: string
          stock_qty?: number
          tags?: string[]
          updated_at?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_categories_id_fk"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_hidden_by_fkey"
            columns: ["hidden_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_section_id_vendor_id_fk"
            columns: ["section_id", "vendor_id"]
            isOneToOne: false
            referencedRelation: "vendor_sections"
            referencedColumns: ["id", "vendor_id"]
          },
          {
            foreignKeyName: "products_vendor_id_vendors_id_fk"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          admin_role_id: string | null
          avatar_url: string | null
          courier_id: string | null
          created_at: string
          full_name: string
          id: string
          member_since: string
          referred_by: string | null
          role: Database["public"]["Enums"]["role"] | null
          updated_at: string
          vendor_id: string | null
        }
        Insert: {
          admin_role_id?: string | null
          avatar_url?: string | null
          courier_id?: string | null
          created_at?: string
          full_name: string
          id: string
          member_since?: string
          referred_by?: string | null
          role?: Database["public"]["Enums"]["role"] | null
          updated_at?: string
          vendor_id?: string | null
        }
        Update: {
          admin_role_id?: string | null
          avatar_url?: string | null
          courier_id?: string | null
          created_at?: string
          full_name?: string
          id?: string
          member_since?: string
          referred_by?: string | null
          role?: Database["public"]["Enums"]["role"] | null
          updated_at?: string
          vendor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_admin_role_id_fkey"
            columns: ["admin_role_id"]
            isOneToOne: false
            referencedRelation: "admin_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_courier_id_couriers_id_fk"
            columns: ["courier_id"]
            isOneToOne: false
            referencedRelation: "couriers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_referred_by_profiles_id_fk"
            columns: ["referred_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_vendor_id_vendors_id_fk"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      push_tokens: {
        Row: {
          created_at: string
          delivery_alerts: boolean
          locale: string
          new_vendors: boolean
          order_updates: boolean
          platform: string
          promotions: boolean
          token: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          delivery_alerts?: boolean
          locale?: string
          new_vendors?: boolean
          order_updates?: boolean
          platform: string
          promotions?: boolean
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          delivery_alerts?: boolean
          locale?: string
          new_vendors?: boolean
          order_updates?: boolean
          platform?: string
          promotions?: boolean
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      specialties: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name_en: string
          name_fr: string
          position: number
          slug: string
          updated_at: string
          vendor_type: Database["public"]["Enums"]["vendor_type"]
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name_en: string
          name_fr: string
          position?: number
          slug: string
          updated_at?: string
          vendor_type: Database["public"]["Enums"]["vendor_type"]
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name_en?: string
          name_fr?: string
          position?: number
          slug?: string
          updated_at?: string
          vendor_type?: Database["public"]["Enums"]["vendor_type"]
        }
        Relationships: []
      }
      support_conversations: {
        Row: {
          created_at: string
          customer_id: string
          escalated_at: string | null
          id: string
          last_message_at: string
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["support_conversation_status"]
        }
        Insert: {
          created_at?: string
          customer_id: string
          escalated_at?: string | null
          id?: string
          last_message_at?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["support_conversation_status"]
        }
        Update: {
          created_at?: string
          customer_id?: string
          escalated_at?: string | null
          id?: string
          last_message_at?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["support_conversation_status"]
        }
        Relationships: [
          {
            foreignKeyName: "support_conversations_customer_id_profiles_id_fk"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_conversations_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_messages: {
        Row: {
          author_id: string | null
          content: string
          conversation_id: string
          created_at: string
          id: string
          role: Database["public"]["Enums"]["support_message_role"]
        }
        Insert: {
          author_id?: string | null
          content: string
          conversation_id: string
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["support_message_role"]
        }
        Update: {
          author_id?: string | null
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["support_message_role"]
        }
        Relationships: [
          {
            foreignKeyName: "support_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_messages_conversation_id_support_conversations_id_fk"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "support_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_categories: {
        Row: {
          category_id: string
          vendor_id: string
        }
        Insert: {
          category_id: string
          vendor_id: string
        }
        Update: {
          category_id?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_categories_category_id_categories_id_fk"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_categories_vendor_id_vendors_id_fk"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_hours: {
        Row: {
          close: string
          closed: boolean
          day: number
          id: string
          open: string
          vendor_id: string
        }
        Insert: {
          close: string
          closed?: boolean
          day: number
          id?: string
          open: string
          vendor_id: string
        }
        Update: {
          close?: string
          closed?: boolean
          day?: number
          id?: string
          open?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_hours_vendor_id_vendors_id_fk"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_issue_messages: {
        Row: {
          attachments: string[]
          author: Database["public"]["Enums"]["vendor_issue_author"]
          author_id: string | null
          body: string
          created_at: string
          id: string
          order_id: string
        }
        Insert: {
          attachments?: string[]
          author: Database["public"]["Enums"]["vendor_issue_author"]
          author_id?: string | null
          body: string
          created_at?: string
          id?: string
          order_id: string
        }
        Update: {
          attachments?: string[]
          author?: Database["public"]["Enums"]["vendor_issue_author"]
          author_id?: string | null
          body?: string
          created_at?: string
          id?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_issue_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_issue_messages_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "vendor_issues"
            referencedColumns: ["order_id"]
          },
        ]
      }
      vendor_issues: {
        Row: {
          at: string
          attachments: string[]
          awaiting_shop: boolean
          message: string
          order_id: string
          reason: Database["public"]["Enums"]["vendor_issue_reason"]
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["vendor_issue_status"]
        }
        Insert: {
          at?: string
          attachments?: string[]
          awaiting_shop?: boolean
          message: string
          order_id: string
          reason: Database["public"]["Enums"]["vendor_issue_reason"]
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["vendor_issue_status"]
        }
        Update: {
          at?: string
          attachments?: string[]
          awaiting_shop?: boolean
          message?: string
          order_id?: string
          reason?: Database["public"]["Enums"]["vendor_issue_reason"]
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["vendor_issue_status"]
        }
        Relationships: [
          {
            foreignKeyName: "vendor_issues_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_issues_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_registrations: {
        Row: {
          bank_document_path: string | null
          business_number_document_path: string | null
          contact_name: string
          contact_phone: string
          gst_number: string | null
          id_document_path: string | null
          legal_name: string | null
          mapaq_document_path: string | null
          mapaq_expires_on: string | null
          mapaq_number: string | null
          neq: string | null
          payout_method: string | null
          qst_number: string | null
          submitted_at: string
          vendor_id: string
        }
        Insert: {
          bank_document_path?: string | null
          business_number_document_path?: string | null
          contact_name: string
          contact_phone: string
          gst_number?: string | null
          id_document_path?: string | null
          legal_name?: string | null
          mapaq_document_path?: string | null
          mapaq_expires_on?: string | null
          mapaq_number?: string | null
          neq?: string | null
          payout_method?: string | null
          qst_number?: string | null
          submitted_at?: string
          vendor_id: string
        }
        Update: {
          bank_document_path?: string | null
          business_number_document_path?: string | null
          contact_name?: string
          contact_phone?: string
          gst_number?: string | null
          id_document_path?: string | null
          legal_name?: string | null
          mapaq_document_path?: string | null
          mapaq_expires_on?: string | null
          mapaq_number?: string | null
          neq?: string | null
          payout_method?: string | null
          qst_number?: string | null
          submitted_at?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_registrations_vendor_id_vendors_id_fk"
            columns: ["vendor_id"]
            isOneToOne: true
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_sections: {
        Row: {
          id: string
          name_fr: string
          position: number
          vendor_id: string
        }
        Insert: {
          id?: string
          name_fr: string
          position?: number
          vendor_id: string
        }
        Update: {
          id?: string
          name_fr?: string
          position?: number
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_sections_vendor_id_vendors_id_fk"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "vendors"
            referencedColumns: ["id"]
          },
        ]
      }
      vendors: {
        Row: {
          address_lat: number
          address_lng: number
          address_postal_code: string
          address_street: string
          city: string
          cover_url: string | null
          created_at: string
          delivery_eta_min: number
          id: string
          is_halal_certified: boolean
          logo_url: string | null
          name: string
          neighborhood: string
          owner_id: string
          rating: number
          review_count: number
          reviewed_at: string | null
          reviewed_by: string | null
          slug: string
          specialty_fr: string
          specialty_id: string | null
          status: Database["public"]["Enums"]["vendor_status"]
          status_reason: string | null
          updated_at: string
          vendor_type: Database["public"]["Enums"]["vendor_type"]
        }
        Insert: {
          address_lat: number
          address_lng: number
          address_postal_code: string
          address_street: string
          city: string
          cover_url?: string | null
          created_at?: string
          delivery_eta_min: number
          id?: string
          is_halal_certified?: boolean
          logo_url?: string | null
          name: string
          neighborhood: string
          owner_id: string
          rating?: number
          review_count?: number
          reviewed_at?: string | null
          reviewed_by?: string | null
          slug: string
          specialty_fr: string
          specialty_id?: string | null
          status?: Database["public"]["Enums"]["vendor_status"]
          status_reason?: string | null
          updated_at?: string
          vendor_type: Database["public"]["Enums"]["vendor_type"]
        }
        Update: {
          address_lat?: number
          address_lng?: number
          address_postal_code?: string
          address_street?: string
          city?: string
          cover_url?: string | null
          created_at?: string
          delivery_eta_min?: number
          id?: string
          is_halal_certified?: boolean
          logo_url?: string | null
          name?: string
          neighborhood?: string
          owner_id?: string
          rating?: number
          review_count?: number
          reviewed_at?: string | null
          reviewed_by?: string | null
          slug?: string
          specialty_fr?: string
          specialty_id?: string | null
          status?: Database["public"]["Enums"]["vendor_status"]
          status_reason?: string | null
          updated_at?: string
          vendor_type?: Database["public"]["Enums"]["vendor_type"]
        }
        Relationships: [
          {
            foreignKeyName: "vendors_owner_id_profiles_id_fk"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendors_reviewed_by_profiles_id_fk"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendors_specialty_id_fkey"
            columns: ["specialty_id"]
            isOneToOne: false
            referencedRelation: "specialties"
            referencedColumns: ["id"]
          },
        ]
      }
      waitlist_signups: {
        Row: {
          created_at: string
          email: string
          id: string
          source: string
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          source?: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          source?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      address_delete: {
        Args: { p_address_id: string; p_profile_id: string }
        Returns: boolean
      }
      address_update: {
        Args: {
          p_address_id: string
          p_city?: string
          p_is_default?: boolean
          p_label?: string
          p_lat?: number
          p_lng?: number
          p_postal_code?: string
          p_profile_id: string
          p_street?: string
        }
        Returns: {
          city: string
          created_at: string
          delivery_notes: string | null
          door_code: string | null
          dropoff: string
          id: string
          is_default: boolean
          label: string
          lat: number
          lng: number
          postal_code: string
          profile_id: string
          street: string
          unit: string | null
        }
        SetofOptions: {
          from: "*"
          to: "addresses"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_auth_users: {
        Args: { p_ids: string[] }
        Returns: {
          banned_until: string
          email: string
          email_confirmed_at: string
          id: string
          last_sign_in_at: string
          phone: string
        }[]
      }
      admin_coupon_deactivate: {
        Args: { p_admin_id: string; p_coupon_id: string; p_reason: string }
        Returns: undefined
      }
      admin_courier_stats: { Args: { p_courier_id: string }; Returns: Json }
      admin_decide_courier_change: {
        Args: { p_admin_id: string; p_approve: boolean; p_note?: string; p_request_id: string }
        Returns: Json
      }
      admin_decide_courier: {
        Args: {
          p_action: string
          p_admin_id: string
          p_courier_id: string
          p_from: string
          p_label: string
          p_reason: string
          p_to: string
        }
        Returns: {
          base_lat: number
          base_lng: number
          city: string
          delivery_count: number
          full_name: string
          id: string
          is_online: boolean
          joined_at: string
          last_seen_at: string | null
          licence_number: string | null
          phone: string
          photo_url: string | null
          plate: string | null
          postal_code: string | null
          rating: number
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["courier_status"]
          status_reason: string | null
          user_id: string
          vehicle: Database["public"]["Enums"]["vehicle_type"]
        }
        SetofOptions: {
          from: "*"
          to: "couriers"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_decide_vendor: {
        Args: {
          p_action: string
          p_admin_id: string
          p_from: string
          p_label: string
          p_reason: string
          p_to: string
          p_vendor_id: string
        }
        Returns: {
          address_lat: number
          address_lng: number
          address_postal_code: string
          address_street: string
          city: string
          cover_url: string | null
          created_at: string
          delivery_eta_min: number
          id: string
          is_halal_certified: boolean
          logo_url: string | null
          name: string
          neighborhood: string
          owner_id: string
          rating: number
          review_count: number
          reviewed_at: string | null
          reviewed_by: string | null
          slug: string
          specialty_fr: string
          specialty_id: string | null
          status: Database["public"]["Enums"]["vendor_status"]
          status_reason: string | null
          updated_at: string
          vendor_type: Database["public"]["Enums"]["vendor_type"]
        }
        SetofOptions: {
          from: "*"
          to: "vendors"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_grant_admin: {
        Args: {
          p_actor_id: string
          p_full_name: string
          p_role_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      admin_insights: { Args: { p_area: string }; Returns: Json }
      admin_list_orders: {
        Args: {
          p_dir?: string
          p_id_prefix?: string
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_sort?: string
          p_status?: string
          p_vendor_id?: string
        }
        Returns: Json
      }
      admin_list_users: {
        Args: {
          p_dir?: string
          p_limit?: number
          p_offset?: number
          p_pattern?: string
          p_role?: string
          p_sort?: string
        }
        Returns: Json
      }
      admin_order_cancel: {
        Args: {
          p_admin_id: string
          p_courier_at_fault?: boolean
          p_from: string
          p_keep_sale?: boolean
          p_order_id: string
          p_reason: string
        }
        Returns: Json
      }
      admin_overview: {
        Args: {
          p_cur_end: string
          p_cur_start: string
          p_day_from: string
          p_day_to: string
          p_prev_start: string
        }
        Returns: Json
      }
      admin_payout_attempts: {
        Args: {
          p_courier_id?: string
          p_limit?: number
          p_offset?: number
          p_run_id?: string
          p_status?: string
        }
        Returns: Json
      }
      admin_payout_insights: { Args: never; Returns: Json }
      admin_payout_runs: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      admin_payouts_owed: {
        Args: {
          p_dir?: string
          p_filter?: string
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_sort?: string
        }
        Returns: Json
      }
      admin_product_set_hidden: {
        Args: {
          p_admin_id: string
          p_hidden: boolean
          p_product_id: string
          p_reason: string
        }
        Returns: undefined
      }
      admin_receipt_resent: {
        Args: { p_admin_id: string; p_order_id: string; p_sent_at: string }
        Returns: undefined
      }
      admin_record_user_block: {
        Args: {
          p_admin_id: string
          p_blocked: boolean
          p_label: string
          p_reason: string
          p_user_id: string
        }
        Returns: undefined
      }
      admin_resolve_courier_issue: {
        Args: { p_admin_id: string; p_note: string; p_order_id: string }
        Returns: {
          at: string
          automatic: boolean
          awaiting_courier: boolean
          message: string
          order_id: string
          reason: Database["public"]["Enums"]["courier_issue_reason"]
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["courier_issue_status"]
        }
        SetofOptions: {
          from: "*"
          to: "courier_issues"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_resolve_dispute: {
        Args: {
          p_admin_id: string
          p_changes: Json
          p_note: string
          p_order_id: string
          p_outcome: string
          p_refund_amount_cad?: number
        }
        Returns: {
          answered_at: string | null
          merchant_reply: string | null
          message: string
          opened_at: string
          order_id: string
          reason: Database["public"]["Enums"]["dispute_reason"]
          refund_amount_cad: number | null
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["dispute_status"]
          waiting_on: Database["public"]["Enums"]["dispute_author"] | null
        }
        SetofOptions: {
          from: "*"
          to: "disputes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_resolve_vendor_issue: {
        Args: { p_admin_id: string; p_note: string; p_order_id: string }
        Returns: {
          at: string
          attachments: string[]
          awaiting_shop: boolean
          message: string
          order_id: string
          reason: Database["public"]["Enums"]["vendor_issue_reason"]
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["vendor_issue_status"]
        }
        SetofOptions: {
          from: "*"
          to: "vendor_issues"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_review_moderate: {
        Args: {
          p_action: string
          p_admin_id: string
          p_order_id: string
          p_reason: string
        }
        Returns: undefined
      }
      admin_revoke_admin: {
        Args: { p_actor_id: string; p_reason: string; p_user_id: string }
        Returns: undefined
      }
      admin_role_delete: {
        Args: { p_actor_id: string; p_id: string }
        Returns: undefined
      }
      admin_role_save: {
        Args: {
          p_actor_id: string
          p_description: string
          p_id: string
          p_name: string
          p_permissions: string[]
          p_slug: string
        }
        Returns: {
          created_at: string
          description: string
          id: string
          is_system: boolean
          name: string
          permissions: string[]
          slug: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "admin_roles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_search: {
        Args: { p_id_prefix?: string; p_pattern: string; p_per_type?: number }
        Returns: Json
      }
      admin_set_admin_role: {
        Args: { p_actor_id: string; p_role_id: string; p_user_id: string }
        Returns: undefined
      }
      admin_specialty_save: {
        Args: {
          p_admin_id: string
          p_id: string
          p_is_active: boolean
          p_name_en: string
          p_name_fr: string
          p_position: number
          p_slug: string
          p_vendor_type: Database["public"]["Enums"]["vendor_type"]
        }
        Returns: {
          created_at: string
          id: string
          is_active: boolean
          name_en: string
          name_fr: string
          position: number
          slug: string
          updated_at: string
          vendor_type: Database["public"]["Enums"]["vendor_type"]
        }
        SetofOptions: {
          from: "*"
          to: "specialties"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_stats: { Args: never; Returns: Json }
      admin_support_reply: {
        Args: {
          p_admin_id: string
          p_content: string
          p_conversation_id: string
        }
        Returns: string
      }
      admin_support_resolve: {
        Args: { p_admin_id: string; p_conversation_id: string }
        Returns: undefined
      }
      admin_user_activity: { Args: { p_profile_id: string }; Returns: Json }
      admin_vendor_stats: { Args: { p_vendor_id: string }; Returns: Json }
      courier_cancel_change: {
        Args: { p_user_id: string }
        Returns: Json
      }
      courier_request_change: {
        Args: {
          p_full_name: string
          p_id_document_path?: string
          p_insurance_document_path?: string
          p_insurance_expiry?: string
          p_insurer_name?: string
          p_licence_document_path?: string
          p_licence_number?: string
          p_note?: string
          p_plate?: string
          p_policy_number?: string
          p_user_id: string
          p_vehicle: string
        }
        Returns: Json
      }
      courier_apply: {
        Args: {
          p_base_lat: number
          p_base_lng: number
          p_city: string
          p_full_name: string
          p_id_document_path?: string
          p_insurance_document_path?: string
          p_insurance_expiry?: string
          p_insurer_name?: string
          p_licence_document_path?: string
          p_licence_number: string
          p_phone: string
          p_plate: string
          p_policy_number?: string
          p_postal_code: string
          p_user_id: string
          p_vehicle: string
        }
        Returns: string
      }
      courier_earnings: {
        Args: { p_courier_id: string; p_since: string }
        Returns: Json
      }
      courier_reapply: {
        Args: {
          p_base_lat: number
          p_base_lng: number
          p_city: string
          p_full_name: string
          p_id_document_path?: string
          p_insurance_document_path?: string
          p_insurance_expiry?: string
          p_insurer_name?: string
          p_licence_document_path?: string
          p_licence_number: string
          p_phone: string
          p_plate: string
          p_policy_number?: string
          p_postal_code: string
          p_user_id: string
          p_vehicle: string
        }
        Returns: Json
      }
      courier_record_location: {
        Args: {
          p_courier_id: string
          p_heading?: number
          p_lat: number
          p_lng: number
          p_order_id: string
        }
        Returns: string
      }
      customer_order_stats: { Args: { p_customer_id: string }; Returns: Json }
      deliveries_running_late: {
        Args: { p_max_late_min?: number; p_min_late_min: number }
        Returns: {
          alerted: boolean
          courier_id: string
          courier_name: string
          customer_name: string
          customer_reported: boolean
          due_at: string
          handover_reason: string | null
          handover_requested: boolean
          has_open_issue: boolean
          late_min: number
          order_id: string
          picked_up_at: string
          reminded: boolean
          total_cad: number
          vendor_id: string
          vendor_name: string
        }[]
      }
      deliveries_awaiting_pickup: {
        Args: { p_max_late_min?: number; p_min_late_min: number }
        Returns: {
          accepted_at: string
          courier_id: string
          courier_name: string
          customer_name: string
          due_at: string
          has_open_issue: boolean
          late_min: number
          order_id: string
          reminded: boolean
          total_cad: number
          vendor_id: string
          vendor_name: string
        }[]
      }
      courier_issue_post: {
        Args: {
          p_author: Database["public"]["Enums"]["courier_issue_author"]
          p_author_id: string
          p_body: string
          p_order_id: string
        }
        Returns: {
          author: Database["public"]["Enums"]["courier_issue_author"]
          author_id: string | null
          body: string
          created_at: string
          id: string
          order_id: string
        }
        SetofOptions: {
          from: "*"
          to: "courier_issue_messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      delivery_complete: {
        Args: {
          p_courier_id: string
          p_earnings_cad: number
          p_from: string
          p_image_path: string
          p_left_at_door?: boolean
          p_method: string
          p_note: string
          p_order_id: string
          p_tip_cad: number
        }
        Returns: undefined
      }
      delivery_customer_absent: {
        Args: { p_courier_id: string; p_order_id: string }
        Returns: Json
      }
      delivery_mark_picked_up: {
        Args: { p_from: string; p_order_id: string }
        Returns: undefined
      }
      delivery_request_handover: {
        Args: {
          p_courier_id: string
          p_lat?: number
          p_lng?: number
          p_note?: string
          p_order_id: string
          p_reason: string
        }
        Returns: Json
      }
      admin_delivery_handover: {
        Args: {
          p_admin_id: string
          p_distance_km: number
          p_done_km: number
          p_duration_min: number
          p_lat: number
          p_lng: number
          p_order_id: string
          p_pay_cad: number
        }
        Returns: Json
      }
      payout_stamp_paid: {
        Args: { p_courier_id: string; p_paid_at: string; p_transfer_id: string }
        Returns: number
      }
      delivery_release: {
        Args: {
          p_courier_id: string
          p_note?: string
          p_order_id: string
          p_reason: string
        }
        Returns: undefined
      }
      dispatch_accept: {
        Args: {
          p_courier_id: string
          p_distance_km: number
          p_dropoff_eta_min: number
          p_earnings_cad: number
          p_offer_id: string
          p_order_id: string
          p_pickup_eta_min: number
          p_pin: string
        }
        Returns: string
      }
      dispatch_expire_lapsed: { Args: never; Returns: number }
      dispatch_next_courier: {
        Args: {
          p_max_pickup_km: number
          p_order_id: string
          p_pickup_lat: number
          p_pickup_lng: number
          p_stale_before: string
        }
        Returns: {
          distance_to_pickup_km: number
          id: string
          vehicle: string
        }[]
      }
      dispatch_offer: {
        Args: {
          p_courier_id: string
          p_distance_to_dropoff_km: number
          p_distance_to_pickup_km: number
          p_estimated_earnings_cad: number
          p_expires_at: string
          p_order_id: string
          p_pickup_paid_km?: number
          p_pickup_pay_cad?: number
          p_vendor_id: string
        }
        Returns: string
      }
      dispatch_stalled_orders: {
        Args: { p_max_waiting_min?: number; p_min_waiting_min: number }
        Returns: {
          handover: boolean
          alerted: boolean
          customer_name: string
          offers: number
          order_id: string
          total_cad: number
          vendor_id: string
          vendor_name: string
          waiting_min: number
          waiting_since: string
        }[]
      }
      dispatch_waiting_orders: {
        Args: { p_limit?: number }
        Returns: {
          dropoff_lat: number
          dropoff_lng: number
          order_id: string
          pickup_lat: number
          pickup_lng: number
          vendor_id: string
        }[]
      }
      dispute_open: {
        Args: {
          p_attachments?: string[]
          p_customer_id: string
          p_message: string
          p_order_id: string
          p_reason: string
        }
        Returns: {
          answered_at: string | null
          merchant_reply: string | null
          message: string
          opened_at: string
          order_id: string
          reason: Database["public"]["Enums"]["dispute_reason"]
          refund_amount_cad: number | null
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["dispute_status"]
          waiting_on: Database["public"]["Enums"]["dispute_author"] | null
        }
        SetofOptions: {
          from: "*"
          to: "disputes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      dispute_post_message: {
        Args: {
          p_addressed_to?: string
          p_attachments?: string[]
          p_author: string
          p_author_id: string
          p_body: string
          p_order_id: string
        }
        Returns: {
          addressed_to: Database["public"]["Enums"]["dispute_author"] | null
          attachments: string[]
          author: Database["public"]["Enums"]["dispute_author"]
          author_id: string | null
          body: string
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["dispute_message_kind"]
          order_id: string
        }
        SetofOptions: {
          from: "*"
          to: "dispute_messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      is_open: {
        Args: { v: Database["public"]["Tables"]["vendors"]["Row"] }
        Returns: boolean
      }
      loyalty_credit_delivered: {
        Args: {
          p_created_at: string
          p_customer_id: string
          p_expires_at: string
          p_order_id: string
          p_points: number
          p_qualifies_for_referral: boolean
          p_referral_points: number
        }
        Returns: string
      }
      merchant_analytics: {
        Args: { p_days: number; p_vendor_id: string }
        Returns: Json
      }
      merchant_balance_at: {
        Args: { p_at: string; p_from?: string; p_vendor_id: string }
        Returns: number
      }
      merchant_ledger: {
        Args: { p_from?: string; p_vendor_id: string }
        Returns: {
          amount_cad: number
          at: string
          coupon_discount_cad: number
          gst_cad: number
          kind: string
          qst_cad: number
          receipt_number: number
          ref_id: string
          subtotal_cad: number
        }[]
      }
      merchant_payout_claim: {
        Args: {
          p_actor_id?: string
          p_from: string
          p_trigger: string
          p_vendor_id: string
        }
        Returns: {
          amount_cad: number
          claimed_at: string
          order_count: number
          payout_id: string
          resumed: boolean
        }[]
      }
      merchant_payout_release: {
        Args: { p_error: string; p_payout_id: string }
        Returns: boolean
      }
      merchant_payouts_owed: {
        Args: { p_from: string; p_vendor_id?: string }
        Returns: {
          account_id: string
          adjustments_cad: number
          oldest_at: string
          order_count: number
          pending_cad: number
          vendor_id: string
          vendor_name: string
        }[]
      }
      order_advance_status: {
        Args: { p_from: string; p_order_id: string; p_to: string }
        Returns: undefined
      }
      order_cancel: {
        Args: {
          p_by: string
          p_by_id?: string
          p_from: string
          p_note?: string
          p_order_id: string
          p_reason?: string
        }
        Returns: Json
      }
      order_cancel_refunded: {
        Args: {
          p_amount_cad: number
          p_order_id: string
          p_reason: string
          p_stripe_refund_id: string
        }
        Returns: boolean
      }
      order_place: {
        Args: {
          p_addr_city: string
          p_addr_label: string
          p_addr_lat: number
          p_addr_lng: number
          p_addr_postal_code: string
          p_addr_street: string
          p_coupon_code?: string
          p_coupon_discount_cad?: number
          p_customer_id: string
          p_customer_name: string
          p_delivery_door_code?: string
          p_delivery_dropoff?: string
          p_delivery_fee_cad: number
          p_delivery_notes?: string
          p_delivery_unit?: string
          p_gst_cad: number
          p_items: Json
          p_payment_intent_id?: string
          p_points_discount_cad?: number
          p_points_redeemed?: number
          p_qst_cad: number
          p_subtotal_cad: number
          p_total_cad: number
          p_vendor_id: string
        }
        Returns: string
      }
      order_refund: {
        Args: {
          p_admin_id: string
          p_amount_cad: number
          p_changes: Json
          p_order_id: string
          p_reason: string
          p_stripe_refund_id: string
        }
        Returns: undefined
      }
      order_review_submit: {
        Args: {
          p_comment?: string
          p_courier_rating?: number
          p_customer_id: string
          p_order_id: string
          p_vendor_rating: number
        }
        Returns: undefined
      }
      order_settlement_refund: {
        Args: { p_order_id: string; p_refund_share: number }
        Returns: string
      }
      orders_awaiting_shop: {
        Args: { p_max_waiting_min?: number; p_min_waiting_min: number }
        Returns: {
          customer_name: string
          order_id: string
          reminded: boolean
          total_cad: number
          vendor_id: string
          vendor_name: string
          waiting_min: number
          waiting_since: string
        }[]
      }
      orders_missing_settlement: {
        Args: { p_limit?: number }
        Returns: {
          commission_cad: number
          coupon_discount_cad: number
          delivery_fee_cad: number
          gst_cad: number
          id: string
          points_discount_cad: number
          qst_cad: number
          refund_amount_cad: number
          refunded_at: string
          status: string
          subtotal_cad: number
          total_cad: number
          vendor_id: string
        }[]
      }
      payout_run_start: {
        Args: { p_actor_id?: string; p_trigger: string }
        Returns: string
      }
      payouts_owed: {
        Args: never
        Returns: {
          account_id: string
          courier_id: string
          pending_cad: number
          run_count: number
        }[]
      }
      product_best_sellers: {
        Args: { p_days?: number; p_limit?: number }
        Returns: {
          product_id: string
          qty: number
        }[]
      }
      product_page: {
        Args: {
          p_approved_only?: boolean
          p_category_id?: string
          p_in_stock_only?: boolean
          p_limit?: number
          p_max_stock?: number
          p_offset?: number
          p_on_sale?: boolean
          p_price_max?: number
          p_price_min?: number
          p_q?: string
          p_section_id?: string
          p_sort?: string
          p_vendor_id?: string
        }
        Returns: Json
      }
      retention_delete_proofs_without_image: {
        Args: { p_days: number }
        Returns: number
      }
      retention_expired_proofs_with_image: {
        Args: { p_days: number }
        Returns: {
          image_path: string
          order_id: string
        }[]
      }
      retention_purge_locations: { Args: { p_days: number }; Returns: number }
      search_suggest: {
        Args: { p_q: string; p_term_limit?: number; p_vendor_limit?: number }
        Returns: Json
      }
      seed_reset: { Args: { p_prefix: string }; Returns: Json }
      settings_update: {
        Args: { p_admin_id: string; p_changes: Json; p_patch: Json }
        Returns: {
          commission_rate: number
          courier_late_release_min: number
          courier_late_remind_min: number
          courier_location_retention_days: number
          delivery_proof_retention_days: number
          double_points_active: boolean
          double_points_ends_at: string | null
          double_points_starts_at: string | null
          id: number
          max_redemption_share: number
          monthly_subscription_cad: number
          no_courier_alert_min: number
          no_courier_cancel_min: number
          payout_account_required: boolean
          points_expiry_months: number
          points_per_cad: number
          points_per_cad_redeemed: number
          referral_min_first_order_cad: number
          referral_reward_points: number
          shop_confirm_cancel_min: number
          shop_confirm_remind_min: number
          subscription_grace_days: number
          subscription_required: boolean
          subscription_trial_days: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "platform_settings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      vendor_issue_post: {
        Args: {
          p_attachments?: string[]
          p_author: Database["public"]["Enums"]["vendor_issue_author"]
          p_author_id: string
          p_body: string
          p_order_id: string
        }
        Returns: {
          attachments: string[]
          author: Database["public"]["Enums"]["vendor_issue_author"]
          author_id: string | null
          body: string
          created_at: string
          id: string
          order_id: string
        }
        SetofOptions: {
          from: "*"
          to: "vendor_issue_messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      vendor_apply: {
        Args: {
          p_bank_document_path: string
          p_business_number_document_path: string
          p_city: string
          p_contact_name: string
          p_contact_phone: string
          p_default_hours: Json
          p_default_sections: string[]
          p_delivery_eta_min: number
          p_gst_number: string
          p_id_document_path: string
          p_is_halal_certified: boolean
          p_lat: number
          p_legal_name: string
          p_lng: number
          p_mapaq_document_path: string
          p_mapaq_expires_on: string
          p_mapaq_number: string
          p_name: string
          p_neq: string
          p_owner_id: string
          p_payout_method: string
          p_postal_code: string
          p_qst_number: string
          p_slug_base: string
          p_specialty_fr: string
          p_street: string
          p_vendor_type: string
        }
        Returns: string
      }
      vendor_order_summary: { Args: { p_vendor_id: string }; Returns: Json }
      vendor_page_nearest: {
        Args: {
          p_halal?: boolean
          p_lat: number
          p_limit?: number
          p_lng: number
          p_max_eta?: number
          p_offset?: number
          p_open_now?: boolean
          p_type?: string
        }
        Returns: Json
      }
      vendor_reapply: {
        Args: {
          p_bank_document_path?: string
          p_business_number_document_path?: string
          p_city: string
          p_contact_name: string
          p_contact_phone: string
          p_delivery_eta_min: number
          p_gst_number: string
          p_id_document_path?: string
          p_is_halal_certified: boolean
          p_lat: number
          p_legal_name: string
          p_lng: number
          p_mapaq_document_path?: string
          p_mapaq_expires_on: string
          p_mapaq_number: string
          p_name: string
          p_neq: string
          p_owner_id: string
          p_payout_method: string
          p_postal_code: string
          p_qst_number: string
          p_specialty_fr: string
          p_specialty_id: string
          p_street: string
        }
        Returns: Json
      }
      vendor_set_categories: {
        Args: { p_category_ids: string[]; p_vendor_id: string }
        Returns: undefined
      }
      vendor_set_hours: {
        Args: { p_vendor_id: string; p_week: Json }
        Returns: undefined
      }
      vendor_subscription_hold: {
        Args: { p_cause: string; p_hold: boolean; p_vendor_id: string }
        Returns: boolean
      }
    }
    Enums: {
      audit_subject:
        | "vendor"
        | "courier"
        | "order"
        | "dispute"
        | "courier_issue"
        | "settings"
        | "user"
        | "specialty"
        | "support"
        | "review"
        | "coupon"
        | "product"
        | "admin_role"
        | "payout"
      coupon_discount_type: "percentage" | "fixed"
      courier_issue_reason:
        | "customer_absent"
        | "wrong_address"
        | "access_problem"
        | "shop_not_ready"
        | "order_incomplete"
        | "cannot_deliver"
        | "other"
      courier_change_status: "pending" | "approved" | "rejected" | "cancelled"
      courier_issue_author: "courier" | "admin"
      courier_issue_status: "open" | "resolved"
      courier_status:
        | "pending"
        | "approved"
        | "suspended"
        | "rejected"
        | "changes_requested"
      dispatch_offer_outcome: "accepted" | "declined" | "expired"
      dispute_author: "customer" | "merchant" | "admin"
      dispute_message_kind: "message" | "request" | "decision"
      dispute_reason:
        | "missing_items"
        | "wrong_order"
        | "quality"
        | "late"
        | "other"
      dispute_status: "open" | "answered" | "resolved" | "rejected"
      loyalty_reason:
        | "order_delivered"
        | "referral_referrer"
        | "referral_referred"
        | "redeemed"
        | "order_refunded"
      order_status:
        | "pending"
        | "confirmed"
        | "preparing"
        | "ready"
        | "out_for_delivery"
        | "delivered"
        | "cancelled"
      proof_method: "photo" | "signature" | "pin"
      role: "customer" | "business" | "courier" | "admin"
      subscription_source: "stripe" | "app_store" | "play_store"
      subscription_status: "inactive" | "active" | "past_due" | "canceled"
      support_conversation_status: "open" | "escalated" | "closed"
      support_message_role: "user" | "assistant" | "system" | "agent"
      vehicle_type: "bike" | "scooter" | "car"
      vendor_issue_author: "shop" | "admin"
      vendor_issue_reason:
        | "courier_late"
        | "courier_conduct"
        | "customer"
        | "payment"
        | "other"
      vendor_issue_status: "open" | "resolved"
      vendor_status:
        | "pending"
        | "approved"
        | "suspended"
        | "rejected"
        | "subscription_hold"
        | "changes_requested"
      vendor_type: "grocery" | "restaurant"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      audit_subject: [
        "vendor",
        "courier",
        "order",
        "dispute",
        "courier_issue",
        "settings",
        "user",
        "specialty",
        "support",
        "review",
        "coupon",
        "product",
        "admin_role",
        "payout",
      ],
      coupon_discount_type: ["percentage", "fixed"],
      courier_issue_reason: [
        "customer_absent",
        "wrong_address",
        "access_problem",
        "shop_not_ready",
        "order_incomplete",
        "cannot_deliver",
        "other",
      ],
      courier_change_status: ["pending", "approved", "rejected", "cancelled"],
      courier_issue_author: ["courier", "admin"],
      courier_issue_status: ["open", "resolved"],
      courier_status: [
        "pending",
        "approved",
        "suspended",
        "rejected",
        "changes_requested",
      ],
      dispatch_offer_outcome: ["accepted", "declined", "expired"],
      dispute_author: ["customer", "merchant", "admin"],
      dispute_message_kind: ["message", "request", "decision"],
      dispute_reason: [
        "missing_items",
        "wrong_order",
        "quality",
        "late",
        "other",
      ],
      dispute_status: ["open", "answered", "resolved", "rejected"],
      loyalty_reason: [
        "order_delivered",
        "referral_referrer",
        "referral_referred",
        "redeemed",
        "order_refunded",
      ],
      order_status: [
        "pending",
        "confirmed",
        "preparing",
        "ready",
        "out_for_delivery",
        "delivered",
        "cancelled",
      ],
      proof_method: ["photo", "signature", "pin"],
      role: ["customer", "business", "courier", "admin"],
      subscription_source: ["stripe", "app_store", "play_store"],
      subscription_status: ["inactive", "active", "past_due", "canceled"],
      support_conversation_status: ["open", "escalated", "closed"],
      support_message_role: ["user", "assistant", "system", "agent"],
      vehicle_type: ["bike", "scooter", "car"],
      vendor_issue_author: ["shop", "admin"],
      vendor_issue_reason: [
        "courier_late",
        "courier_conduct",
        "customer",
        "payment",
        "other",
      ],
      vendor_issue_status: ["open", "resolved"],
      vendor_status: [
        "pending",
        "approved",
        "suspended",
        "rejected",
        "subscription_hold",
        "changes_requested",
      ],
      vendor_type: ["grocery", "restaurant"],
    },
  },
} as const
