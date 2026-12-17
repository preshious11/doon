export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      ai_prompts: {
        Row: {
          created_at: string
          is_active: boolean
          key: string
          notes: string | null
          text: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          is_active?: boolean
          key: string
          notes?: string | null
          text: string
          version: number
        }
        Update: {
          created_at?: string
          is_active?: boolean
          key?: string
          notes?: string | null
          text?: string
          version?: number
        }
        Relationships: []
      }
      ai_requests: {
        Row: {
          at: string
          id: number
          kind: string
          model: string
          ms: number | null
          ok: boolean
          rate_limited: boolean
          status: number | null
        }
        ComputedFields: never
        Insert: {
          at?: string
          id?: never
          kind: string
          model: string
          ms?: number | null
          ok: boolean
          rate_limited?: boolean
          status?: number | null
        }
        Update: {
          at?: string
          id?: never
          kind?: string
          model?: string
          ms?: number | null
          ok?: boolean
          rate_limited?: boolean
          status?: number | null
        }
        Relationships: []
      }
      alert_settings: {
        Row: {
          asset_class: Database["public"]["Enums"]["asset_class"] | null
          description: string
          id: string
          key: string
          value: string
        }
        ComputedFields: never
        Insert: {
          asset_class?: Database["public"]["Enums"]["asset_class"] | null
          description: string
          id?: string
          key: string
          value: string
        }
        Update: {
          asset_class?: Database["public"]["Enums"]["asset_class"] | null
          description?: string
          id?: string
          key?: string
          value?: string
        }
        Relationships: []
      }
      app_copy: {
        Row: {
          key: string
          locale: string
          max_len: number
          text: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          key: string
          locale?: string
          max_len: number
          text: string
          updated_at?: string
          version?: number
        }
        Update: {
          key?: string
          locale?: string
          max_len?: number
          text?: string
          updated_at?: string
          version?: number
        }
        Relationships: []
      }
      app_errors: {
        Row: {
          app_version: string | null
          at: string
          id: number
          message: string
          platform: string | null
          screen: string | null
          stack: string | null
        }
        ComputedFields: never
        Insert: {
          app_version?: string | null
          at?: string
          id?: never
          message: string
          platform?: string | null
          screen?: string | null
          stack?: string | null
        }
        Update: {
          app_version?: string | null
          at?: string
          id?: never
          message?: string
          platform?: string | null
          screen?: string | null
          stack?: string | null
        }
        Relationships: []
      }
      app_flags: {
        Row: {
          description: string
          key: string
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          description?: string
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          description?: string
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      app_secrets: {
        Row: {
          key: string
          value: string
        }
        ComputedFields: never
        Insert: {
          key: string
          value: string
        }
        Update: {
          key?: string
          value?: string
        }
        Relationships: []
      }
      assets: {
        Row: {
          asset_class: Database["public"]["Enums"]["asset_class"]
          created_at: string
          currency_symbol: string | null
          featured_rank: number | null
          icon_url: string | null
          id: string
          is_active: boolean
          is_stale: boolean
          kind: string
          name: string
          news_keywords: string[]
          price_decimals: number
          proxy_of: string | null
          quote_delay_minutes: number
          quote_provider: string | null
          quote_symbol: string | null
          shows_currency_symbol: boolean
          stale_reason: string | null
          symbol: string
          tv_symbol: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asset_class: Database["public"]["Enums"]["asset_class"]
          created_at?: string
          currency_symbol?: string | null
          featured_rank?: number | null
          icon_url?: string | null
          id?: string
          is_active?: boolean
          is_stale?: boolean
          kind?: string
          name: string
          news_keywords?: string[]
          price_decimals?: number
          proxy_of?: string | null
          quote_delay_minutes?: number
          quote_provider?: string | null
          quote_symbol?: string | null
          shows_currency_symbol?: boolean
          stale_reason?: string | null
          symbol: string
          tv_symbol?: string | null
          updated_at?: string
        }
        Update: {
          asset_class?: Database["public"]["Enums"]["asset_class"]
          created_at?: string
          currency_symbol?: string | null
          featured_rank?: number | null
          icon_url?: string | null
          id?: string
          is_active?: boolean
          is_stale?: boolean
          kind?: string
          name?: string
          news_keywords?: string[]
          price_decimals?: number
          proxy_of?: string | null
          quote_delay_minutes?: number
          quote_provider?: string | null
          quote_symbol?: string | null
          shows_currency_symbol?: boolean
          stale_reason?: string | null
          symbol?: string
          tv_symbol?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      backup_log: {
        Row: {
          at: string
          data_bytes: number | null
          dump_name: string
          id: number
          ok: boolean
          rows_total: number
          tables: number
        }
        ComputedFields: never
        Insert: {
          at?: string
          data_bytes?: number | null
          dump_name: string
          id?: never
          ok: boolean
          rows_total: number
          tables: number
        }
        Update: {
          at?: string
          data_bytes?: number | null
          dump_name?: string
          id?: never
          ok?: boolean
          rows_total?: number
          tables?: number
        }
        Relationships: []
      }
      candle_final_conflicts: {
        Row: {
          asset_id: string
          open_time: string
          provider: string
          timeframe: Database["public"]["Enums"]["timeframe"]
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          open_time: string
          provider: string
          timeframe: Database["public"]["Enums"]["timeframe"]
        }
        Update: {
          asset_id?: string
          open_time?: string
          provider?: string
          timeframe?: Database["public"]["Enums"]["timeframe"]
        }
        Relationships: [
          {
            foreignKeyName: "candle_final_conflicts_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      candles: {
        Row: {
          asset_id: string
          close: number
          fetched_at: string
          high: number
          is_final: boolean
          low: number
          open: number
          open_time: string
          response_arrived_at: string | null
          source: string
          timeframe: Database["public"]["Enums"]["timeframe"]
          validated_close_at: string | null
          volume: number | null
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          close: number
          fetched_at?: string
          high: number
          is_final?: boolean
          low: number
          open: number
          open_time: string
          response_arrived_at?: string | null
          source: string
          timeframe: Database["public"]["Enums"]["timeframe"]
          validated_close_at?: string | null
          volume?: number | null
        }
        Update: {
          asset_id?: string
          close?: number
          fetched_at?: string
          high?: number
          is_final?: boolean
          low?: number
          open?: number
          open_time?: string
          response_arrived_at?: string | null
          source?: string
          timeframe?: Database["public"]["Enums"]["timeframe"]
          validated_close_at?: string | null
          volume?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "candles_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      circuit_events: {
        Row: {
          at: string
          id: number
          reason: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          id?: never
          reason: string
        }
        Update: {
          at?: string
          id?: never
          reason?: string
        }
        Relationships: []
      }
      data_sources: {
        Row: {
          created_at: string
          credit: string
          id: string
          name: string
          sort_order: number
          url: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credit: string
          id: string
          name: string
          sort_order: number
          url?: string | null
        }
        Update: {
          created_at?: string
          credit?: string
          id?: string
          name?: string
          sort_order?: number
          url?: string | null
        }
        Relationships: []
      }
      economic_events: {
        Row: {
          affected_classes: Database["public"]["Enums"]["asset_class"][]
          country: string
          created_at: string
          id: string
          impact: string
          local_date: string
          local_time: string
          local_tz: string
          name: string
          scheduled_at_utc: string
          source_url: string
        }
        ComputedFields: never
        Insert: {
          affected_classes: Database["public"]["Enums"]["asset_class"][]
          country?: string
          created_at?: string
          id?: string
          impact: string
          local_date: string
          local_time: string
          local_tz?: string
          name: string
          scheduled_at_utc: string
          source_url: string
        }
        Update: {
          affected_classes?: Database["public"]["Enums"]["asset_class"][]
          country?: string
          created_at?: string
          id?: string
          impact?: string
          local_date?: string
          local_time?: string
          local_tz?: string
          name?: string
          scheduled_at_utc?: string
          source_url?: string
        }
        Relationships: []
      }
      experience_levels: {
        Row: {
          id: string
          label: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          id: string
          label: string
          sort_order?: number
        }
        Update: {
          id?: string
          label?: string
          sort_order?: number
        }
        Relationships: []
      }
      feed_health: {
        Row: {
          consecutive_failures: number
          last_error: string | null
          last_error_at: string | null
          last_success_at: string | null
          paused_at: string | null
          source_id: string
        }
        ComputedFields: never
        Insert: {
          consecutive_failures?: number
          last_error?: string | null
          last_error_at?: string | null
          last_success_at?: string | null
          paused_at?: string | null
          source_id: string
        }
        Update: {
          consecutive_failures?: number
          last_error?: string | null
          last_error_at?: string | null
          last_success_at?: string | null
          paused_at?: string | null
          source_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "feed_health_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: true
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      ingest_requests: {
        Row: {
          done: boolean
          missing_since: string | null
          provider: string
          request_id: number
          response_arrived_at: string | null
          sent_at: string
          targets: NonNullable<Json>
          timeframe: Database["public"]["Enums"]["timeframe"]
          unknown_at: string | null
        }
        ComputedFields: never
        Insert: {
          done?: boolean
          missing_since?: string | null
          provider: string
          request_id: number
          response_arrived_at?: string | null
          sent_at?: string
          targets: NonNullable<Json>
          timeframe: Database["public"]["Enums"]["timeframe"]
          unknown_at?: string | null
        }
        Update: {
          done?: boolean
          missing_since?: string | null
          provider?: string
          request_id?: number
          response_arrived_at?: string | null
          sent_at?: string
          targets?: NonNullable<Json>
          timeframe?: Database["public"]["Enums"]["timeframe"]
          unknown_at?: string | null
        }
        Relationships: []
      }
      journal_entries: {
        Row: {
          created_at: string
          id: string
          note: string
          signal_id: string
          updated_at: string
          user_id: string
          user_result_r: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          note?: string
          signal_id: string
          updated_at?: string
          user_id?: string
          user_result_r?: number | null
        }
        Update: {
          created_at?: string
          id?: string
          note?: string
          signal_id?: string
          updated_at?: string
          user_id?: string
          user_result_r?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "journal_entries_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "results_equity_curve"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "journal_entries_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "results_scope"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "journal_entries_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      latest_prices: {
        Row: {
          asset_id: string
          change_24h_pct: number | null
          checked_at: string | null
          fetched_at: string
          is_sample: boolean
          observation_source: string | null
          observed_at: string | null
          price: number
          response_arrived_at: string | null
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          change_24h_pct?: number | null
          checked_at?: string | null
          fetched_at?: string
          is_sample?: boolean
          observation_source?: string | null
          observed_at?: string | null
          price: number
          response_arrived_at?: string | null
        }
        Update: {
          asset_id?: string
          change_24h_pct?: number | null
          checked_at?: string | null
          fetched_at?: string
          is_sample?: boolean
          observation_source?: string | null
          observed_at?: string | null
          price?: number
          response_arrived_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "latest_prices_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: true
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      legal_documents: {
        Row: {
          created_at: string
          kind: string
          sections: NonNullable<Json>
          title: string
          updated_label: string
          version: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          kind: string
          sections: NonNullable<Json>
          title: string
          updated_label: string
          version: string
        }
        Update: {
          created_at?: string
          kind?: string
          sections?: NonNullable<Json>
          title?: string
          updated_label?: string
          version?: string
        }
        Relationships: []
      }
      lessons: {
        Row: {
          body: string
          category: string | null
          cover_url: string | null
          created_at: string
          curated: boolean
          glossary_term: string | null
          id: string
          level: string | null
          published_at: string | null
          reading_minutes: number | null
          sections: NonNullable<Json>
          sort_order: number
          source_name: string | null
          title: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          category?: string | null
          cover_url?: string | null
          created_at?: string
          curated?: boolean
          glossary_term?: string | null
          id?: string
          level?: string | null
          published_at?: string | null
          reading_minutes?: number | null
          sections?: NonNullable<Json>
          sort_order?: number
          source_name?: string | null
          title: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          body?: string
          category?: string | null
          cover_url?: string | null
          created_at?: string
          curated?: boolean
          glossary_term?: string | null
          id?: string
          level?: string | null
          published_at?: string | null
          reading_minutes?: number | null
          sections?: NonNullable<Json>
          sort_order?: number
          source_name?: string | null
          title?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lessons_level_fkey"
            columns: ["level"]
            isOneToOne: false
            referencedRelation: "experience_levels"
            referencedColumns: ["id"]
          },
        ]
      }
      market_alerts: {
        Row: {
          affected_classes: Database["public"]["Enums"]["asset_class"][] | null
          article_id: string | null
          asset_class: Database["public"]["Enums"]["asset_class"] | null
          asset_id: string | null
          body: string | null
          change_pct: number | null
          created_at: string
          dedupe_key: string | null
          event_id: string | null
          expires_at: string | null
          headline: string
          id: string
          is_internal: boolean
          is_sample: boolean
          kind: string
          severity: string
          signal_id: string | null
          window_minutes: number | null
        }
        ComputedFields: never
        Insert: {
          affected_classes?: Database["public"]["Enums"]["asset_class"][] | null
          article_id?: string | null
          asset_class?: Database["public"]["Enums"]["asset_class"] | null
          asset_id?: string | null
          body?: string | null
          change_pct?: number | null
          created_at?: string
          dedupe_key?: string | null
          event_id?: string | null
          expires_at?: string | null
          headline: string
          id?: string
          is_internal?: boolean
          is_sample?: boolean
          kind?: string
          severity?: string
          signal_id?: string | null
          window_minutes?: number | null
        }
        Update: {
          affected_classes?: Database["public"]["Enums"]["asset_class"][] | null
          article_id?: string | null
          asset_class?: Database["public"]["Enums"]["asset_class"] | null
          asset_id?: string | null
          body?: string | null
          change_pct?: number | null
          created_at?: string
          dedupe_key?: string | null
          event_id?: string | null
          expires_at?: string | null
          headline?: string
          id?: string
          is_internal?: boolean
          is_sample?: boolean
          kind?: string
          severity?: string
          signal_id?: string | null
          window_minutes?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "market_alerts_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "news_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_alerts_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_alerts_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "economic_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "market_alerts_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "results_equity_curve"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "market_alerts_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "results_scope"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "market_alerts_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      market_context: {
        Row: {
          fetched_at: string
          key: string
          label: string
          observed_at: string
          source: string
          value: number
        }
        ComputedFields: never
        Insert: {
          fetched_at?: string
          key: string
          label: string
          observed_at: string
          source: string
          value: number
        }
        Update: {
          fetched_at?: string
          key?: string
          label?: string
          observed_at?: string
          source?: string
          value?: number
        }
        Relationships: []
      }
      news_article_assets: {
        Row: {
          article_id: string
          asset_id: string
        }
        ComputedFields: never
        Insert: {
          article_id: string
          asset_id: string
        }
        Update: {
          article_id?: string
          asset_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "news_article_assets_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "news_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "news_article_assets_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      news_articles: {
        Row: {
          category: string | null
          created_at: string
          headline_key: string | null
          id: string
          image_url: string | null
          is_sample: boolean
          paragraphs: string[]
          published_at: string
          source_id: string | null
          source_name: string | null
          summary: string | null
          title: string
          url: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          headline_key?: string | null
          id?: string
          image_url?: string | null
          is_sample?: boolean
          paragraphs?: string[]
          published_at?: string
          source_id?: string | null
          source_name?: string | null
          summary?: string | null
          title: string
          url: string
        }
        Update: {
          category?: string | null
          created_at?: string
          headline_key?: string | null
          id?: string
          image_url?: string | null
          is_sample?: boolean
          paragraphs?: string[]
          published_at?: string
          source_id?: string | null
          source_name?: string | null
          summary?: string | null
          title?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "news_articles_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      news_requests: {
        Row: {
          missing_since: string | null
          request_id: number
          sent_at: string
          source_id: string
          unknown_at: string | null
        }
        ComputedFields: never
        Insert: {
          missing_since?: string | null
          request_id: number
          sent_at?: string
          source_id: string
          unknown_at?: string | null
        }
        Update: {
          missing_since?: string | null
          request_id?: number
          sent_at?: string
          source_id?: string
          unknown_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "news_requests_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_log: {
        Row: {
          body: string | null
          data: Json | null
          error: string | null
          id: string
          kind: Database["public"]["Enums"]["notification_kind"]
          ref_id: string | null
          sent_at: string
          status: string
          title: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          data?: Json | null
          error?: string | null
          id?: string
          kind: Database["public"]["Enums"]["notification_kind"]
          ref_id?: string | null
          sent_at?: string
          status?: string
          title?: string | null
          user_id: string
        }
        Update: {
          body?: string | null
          data?: Json | null
          error?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["notification_kind"]
          ref_id?: string | null
          sent_at?: string
          status?: string
          title?: string | null
          user_id?: string
        }
        Relationships: []
      }
      notification_settings: {
        Row: {
          created_at: string
          market_alerts: boolean
          new_signals: boolean
          news: boolean
          signal_updates: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          market_alerts?: boolean
          new_signals?: boolean
          news?: boolean
          signal_updates?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          market_alerts?: boolean
          new_signals?: boolean
          news?: boolean
          signal_updates?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      operator_alert_attempts: {
        Row: {
          alert_id: number
          attempt: number
          channel: string
          enqueue_outcome: string | null
          id: number
          queued_at: string
          request_id: number | null
          state: string
        }
        ComputedFields: never
        Insert: {
          alert_id: number
          attempt: number
          channel: string
          enqueue_outcome?: never
          id?: never
          queued_at?: string
          request_id?: number | null
          state: string
        }
        Update: {
          alert_id?: number
          attempt?: number
          channel?: string
          enqueue_outcome?: never
          id?: never
          queued_at?: string
          request_id?: number | null
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "operator_alert_attempts_alert_id_fkey"
            columns: ["alert_id"]
            isOneToOne: false
            referencedRelation: "operator_alerts"
            referencedColumns: ["id"]
          },
        ]
      }
      operator_alerts: {
        Row: {
          at: string
          channels: string | null
          id: number
          kind: string
          sent_at: string | null
          severity: string
          status: string
          text: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          channels?: string | null
          id?: never
          kind: string
          sent_at?: string | null
          severity?: string
          status?: string
          text: string
        }
        Update: {
          at?: string
          channels?: string | null
          id?: never
          kind?: string
          sent_at?: string | null
          severity?: string
          status?: string
          text?: string
        }
        Relationships: []
      }
      operator_settings: {
        Row: {
          key: string
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      pipeline_requests: {
        Row: {
          answered_at: string | null
          error_msg: string | null
          request_id: number
          requested_at: string
          status_code: number | null
          timed_out: boolean | null
        }
        ComputedFields: never
        Insert: {
          answered_at?: string | null
          error_msg?: string | null
          request_id: number
          requested_at?: string
          status_code?: number | null
          timed_out?: boolean | null
        }
        Update: {
          answered_at?: string | null
          error_msg?: string | null
          request_id?: number
          requested_at?: string
          status_code?: number | null
          timed_out?: boolean | null
        }
        Relationships: []
      }
      pipeline_runs: {
        Row: {
          finished_at: string | null
          id: string
          lease_until: string | null
          observed_at: string | null
          outcome: string
          request_id: number | null
          requested_at: string
          stages: NonNullable<Json>
          started_at: string | null
          transport: string
        }
        ComputedFields: never
        Insert: {
          finished_at?: string | null
          id?: string
          lease_until?: string | null
          observed_at?: string | null
          outcome?: string
          request_id?: number | null
          requested_at?: string
          stages?: NonNullable<Json>
          started_at?: string | null
          transport?: string
        }
        Update: {
          finished_at?: string | null
          id?: string
          lease_until?: string | null
          observed_at?: string | null
          outcome?: string
          request_id?: number | null
          requested_at?: string
          stages?: NonNullable<Json>
          started_at?: string | null
          transport?: string
        }
        Relationships: []
      }
      platform_assets: {
        Row: {
          asset_id: string
          created_at: string
          id: string
          platform_id: string
          platform_symbol: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          created_at?: string
          id?: string
          platform_id: string
          platform_symbol: string
        }
        Update: {
          asset_id?: string
          created_at?: string
          id?: string
          platform_id?: string
          platform_symbol?: string
        }
        Relationships: [
          {
            foreignKeyName: "platform_assets_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "platform_assets_platform_id_fkey"
            columns: ["platform_id"]
            isOneToOne: false
            referencedRelation: "platforms"
            referencedColumns: ["id"]
          },
        ]
      }
      platforms: {
        Row: {
          app_url: string | null
          created_at: string
          id: string
          is_active: boolean
          link_template: string | null
          logo_url: string | null
          markets: Database["public"]["Enums"]["asset_class"][]
          name: string
          slug: string
          sort_order: number
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          app_url?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          link_template?: string | null
          logo_url?: string | null
          markets?: Database["public"]["Enums"]["asset_class"][]
          name: string
          slug: string
          sort_order?: number
          updated_at?: string
          url?: string | null
        }
        Update: {
          app_url?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          link_template?: string | null
          logo_url?: string | null
          markets?: Database["public"]["Enums"]["asset_class"][]
          name?: string
          slug?: string
          sort_order?: number
          updated_at?: string
          url?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          experience_level: string | null
          id: string
          onboarding_completed_at: string | null
          onboarding_step: number
          preference_revision: number
          terms_accepted_at: string | null
          terms_version: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          experience_level?: string | null
          id: string
          onboarding_completed_at?: string | null
          onboarding_step?: number
          preference_revision?: number
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          experience_level?: string | null
          id?: string
          onboarding_completed_at?: string | null
          onboarding_step?: number
          preference_revision?: number
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_experience_level_fkey"
            columns: ["experience_level"]
            isOneToOne: false
            referencedRelation: "experience_levels"
            referencedColumns: ["id"]
          },
        ]
      }
      provider_alerts: {
        Row: {
          day: string
          level: number
          message: string | null
          provider: string
          raised_at: string
        }
        ComputedFields: never
        Insert: {
          day: string
          level: number
          message?: string | null
          provider: string
          raised_at?: string
        }
        Update: {
          day?: string
          level?: number
          message?: string | null
          provider?: string
          raised_at?: string
        }
        Relationships: []
      }
      provider_calls: {
        Row: {
          called_at: string
          credits: number
          id: number
          provider: string
        }
        ComputedFields: never
        Insert: {
          called_at?: string
          credits: number
          id?: never
          provider: string
        }
        Update: {
          called_at?: string
          credits?: number
          id?: never
          provider?: string
        }
        Relationships: [
          {
            foreignKeyName: "provider_calls_provider_fkey"
            columns: ["provider"]
            isOneToOne: false
            referencedRelation: "provider_limits"
            referencedColumns: ["provider"]
          },
        ]
      }
      provider_limits: {
        Row: {
          paused_reason: string | null
          paused_until: string | null
          per_day: number
          per_minute: number
          provider: string
          reserve_pct: number
          ttl_minutes: number
        }
        ComputedFields: never
        Insert: {
          paused_reason?: string | null
          paused_until?: string | null
          per_day: number
          per_minute: number
          provider: string
          reserve_pct?: number
          ttl_minutes?: number
        }
        Update: {
          paused_reason?: string | null
          paused_until?: string | null
          per_day?: number
          per_minute?: number
          provider?: string
          reserve_pct?: number
          ttl_minutes?: number
        }
        Relationships: []
      }
      provider_notes: {
        Row: {
          allows_calculation: boolean
          allows_display: boolean
          attribution: string | null
          notes: string
          provider: string
          verify_before_launch: boolean
        }
        ComputedFields: never
        Insert: {
          allows_calculation: boolean
          allows_display: boolean
          attribution?: string | null
          notes: string
          provider: string
          verify_before_launch?: boolean
        }
        Update: {
          allows_calculation?: boolean
          allows_display?: boolean
          attribution?: string | null
          notes?: string
          provider?: string
          verify_before_launch?: boolean
        }
        Relationships: []
      }
      push_challenges: {
        Row: {
          closed: boolean
          created_at: string
          deadline: string
          endpoint_hash: string
          expected: string
          id: string
          installation: string
          owner_id: string | null
          platform: string
          verifier: string | null
        }
        ComputedFields: never
        Insert: {
          closed?: boolean
          created_at?: string
          deadline?: string
          endpoint_hash: string
          expected: string
          id?: string
          installation: string
          owner_id?: string | null
          platform: string
          verifier?: string | null
        }
        Update: {
          closed?: boolean
          created_at?: string
          deadline?: string
          endpoint_hash?: string
          expected?: string
          id?: string
          installation?: string
          owner_id?: string | null
          platform?: string
          verifier?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "push_challenges_installation_fkey"
            columns: ["installation"]
            isOneToOne: false
            referencedRelation: "push_installations"
            referencedColumns: ["id"]
          },
        ]
      }
      push_deliveries: {
        Row: {
          attempts: number
          batch_index: number | null
          batch_size: number | null
          created_at: string
          delivered_at: string | null
          error: string | null
          historical_duplicate: boolean
          id: string
          log_id: string
          message: NonNullable<Json>
          next_retry_at: string | null
          receipt_deadline: string | null
          receipt_request_id: number | null
          registration_id: string | null
          request_id: number | null
          status: string
          submitted_at: string | null
          ticket_id: string | null
          token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          batch_index?: number | null
          batch_size?: number | null
          created_at?: string
          delivered_at?: string | null
          error?: string | null
          historical_duplicate?: boolean
          id?: string
          log_id: string
          message: NonNullable<Json>
          next_retry_at?: string | null
          receipt_deadline?: string | null
          receipt_request_id?: number | null
          registration_id?: string | null
          request_id?: number | null
          status?: string
          submitted_at?: string | null
          ticket_id?: string | null
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          attempts?: number
          batch_index?: number | null
          batch_size?: number | null
          created_at?: string
          delivered_at?: string | null
          error?: string | null
          historical_duplicate?: boolean
          id?: string
          log_id?: string
          message?: NonNullable<Json>
          next_retry_at?: string | null
          receipt_deadline?: string | null
          receipt_request_id?: number | null
          registration_id?: string | null
          request_id?: number | null
          status?: string
          submitted_at?: string | null
          ticket_id?: string | null
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_deliveries_log_id_fkey"
            columns: ["log_id"]
            isOneToOne: false
            referencedRelation: "notification_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_deliveries_log_id_fkey"
            columns: ["log_id"]
            isOneToOne: false
            referencedRelation: "push_delivery_report"
            referencedColumns: ["notification_id"]
          },
        ]
      }
      push_installations: {
        Row: {
          generation: string
          id: string
          issued_at: string
          issued_by: string | null
          last_action: string | null
          previous_generation: string | null
          verifier: string
        }
        ComputedFields: never
        Insert: {
          generation?: string
          id?: string
          issued_at?: string
          issued_by?: string | null
          last_action?: string | null
          previous_generation?: string | null
          verifier: string
        }
        Update: {
          generation?: string
          id?: string
          issued_at?: string
          issued_by?: string | null
          last_action?: string | null
          previous_generation?: string | null
          verifier?: string
        }
        Relationships: []
      }
      push_tokens: {
        Row: {
          created_at: string
          device_platform: string
          expires_at: string | null
          id: string
          installation: string | null
          last_seen_at: string
          token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_platform: string
          expires_at?: string | null
          id?: string
          installation?: string | null
          last_seen_at?: string
          token: string
          user_id: string
        }
        Update: {
          created_at?: string
          device_platform?: string
          expires_at?: string | null
          id?: string
          installation?: string | null
          last_seen_at?: string
          token?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_tokens_installation_fkey"
            columns: ["installation"]
            isOneToOne: false
            referencedRelation: "push_installations"
            referencedColumns: ["id"]
          },
        ]
      }
      quote_requests: {
        Row: {
          assets: NonNullable<Json>
          request_id: number
          sent_at: string
        }
        ComputedFields: never
        Insert: {
          assets: NonNullable<Json>
          request_id: number
          sent_at?: string
        }
        Update: {
          assets?: NonNullable<Json>
          request_id?: number
          sent_at?: string
        }
        Relationships: []
      }
      results_method: {
        Row: {
          created_at: string
          sections: NonNullable<Json>
          title: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          sections: NonNullable<Json>
          title: string
          version: number
        }
        Update: {
          created_at?: string
          sections?: NonNullable<Json>
          title?: string
          version?: number
        }
        Relationships: []
      }
      retention_config: {
        Row: {
          emergency_keep: number
          keep: number
          key: string
          note: string | null
          unit: string
        }
        ComputedFields: never
        Insert: {
          emergency_keep: number
          keep: number
          key: string
          note?: string | null
          unit: string
        }
        Update: {
          emergency_keep?: number
          keep?: number
          key?: string
          note?: string | null
          unit?: string
        }
        Relationships: []
      }
      retention_runs: {
        Row: {
          at: string
          deleted: NonNullable<Json>
          duration_ms: number
          emergency: boolean
          id: number
        }
        ComputedFields: never
        Insert: {
          at?: string
          deleted: NonNullable<Json>
          duration_ms: number
          emergency?: boolean
          id?: never
        }
        Update: {
          at?: string
          deleted?: NonNullable<Json>
          duration_ms?: number
          emergency?: boolean
          id?: never
        }
        Relationships: []
      }
      rule_explainers: {
        Row: {
          body: NonNullable<Json>
          created_at: string
          is_active: boolean
          notes: string | null
          rule: string
          version: number
        }
        ComputedFields: never
        Insert: {
          body: NonNullable<Json>
          created_at?: string
          is_active?: boolean
          notes?: string | null
          rule: string
          version: number
        }
        Update: {
          body?: NonNullable<Json>
          created_at?: string
          is_active?: boolean
          notes?: string | null
          rule?: string
          version?: number
        }
        Relationships: []
      }
      rule_lessons: {
        Row: {
          body: string
          created_at: string
          reading_minutes: number
          rule: string
          title: string
          version: number
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          reading_minutes: number
          rule: string
          title: string
          version: number
        }
        Update: {
          body?: string
          created_at?: string
          reading_minutes?: number
          rule?: string
          title?: string
          version?: number
        }
        Relationships: []
      }
      rule_runs: {
        Row: {
          asset_id: string
          candle_open_time: string
          ran_at: string
          timeframe: Database["public"]["Enums"]["timeframe"]
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          candle_open_time: string
          ran_at?: string
          timeframe: Database["public"]["Enums"]["timeframe"]
        }
        Update: {
          asset_id?: string
          candle_open_time?: string
          ran_at?: string
          timeframe?: Database["public"]["Enums"]["timeframe"]
        }
        Relationships: [
          {
            foreignKeyName: "rule_runs_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      self_check_results: {
        Row: {
          at: string
          details: NonNullable<Json>
          id: number
          ok: boolean
        }
        ComputedFields: never
        Insert: {
          at?: string
          details: NonNullable<Json>
          id?: never
          ok: boolean
        }
        Update: {
          at?: string
          details?: NonNullable<Json>
          id?: never
          ok?: boolean
        }
        Relationships: []
      }
      signal_audit: {
        Row: {
          action: string
          changed_at: string
          changed_by: string
          id: string
          new_values: Json | null
          old_values: NonNullable<Json>
          reason: string
          signal_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          changed_at?: string
          changed_by: string
          id?: string
          new_values?: Json | null
          old_values: NonNullable<Json>
          reason: string
          signal_id: string
        }
        Update: {
          action?: string
          changed_at?: string
          changed_by?: string
          id?: string
          new_values?: Json | null
          old_values?: NonNullable<Json>
          reason?: string
          signal_id?: string
        }
        Relationships: []
      }
      signal_candidates: {
        Row: {
          ai_approved_at: string | null
          ai_approved_by: string | null
          ai_attempts: number
          ai_edited_at: string | null
          ai_edited_by: string | null
          ai_enriched: boolean
          ai_facts: Json | null
          ai_failures: NonNullable<Json>
          ai_next_at: string | null
          ai_status: string
          ai_text: string | null
          ai_until: string | null
          ai_version: number | null
          asset_id: string | null
          atr: number | null
          candle_open_time: string | null
          created_at: string
          direction: Database["public"]["Enums"]["direction"] | null
          entry_price: number | null
          id: string
          published_signal_id: string | null
          rationale: string | null
          rationale_beginner: string | null
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          rule: string | null
          source_id: string | null
          source_ref: string | null
          status: Database["public"]["Enums"]["candidate_status"]
          stop_loss: number | null
          timeframe: Database["public"]["Enums"]["timeframe"] | null
          tp1: number | null
          tp2: number | null
          tp3: number | null
          updated_at: string
          vet_notes: Json | null
          vetted_at: string | null
          build_candidate_facts: Json | null
        }
        ComputedFields: "build_candidate_facts"
        Insert: {
          ai_approved_at?: string | null
          ai_approved_by?: string | null
          ai_attempts?: number
          ai_edited_at?: string | null
          ai_edited_by?: string | null
          ai_enriched?: boolean
          ai_facts?: Json | null
          ai_failures?: NonNullable<Json>
          ai_next_at?: string | null
          ai_status?: string
          ai_text?: string | null
          ai_until?: string | null
          ai_version?: number | null
          asset_id?: string | null
          atr?: number | null
          candle_open_time?: string | null
          created_at?: string
          direction?: Database["public"]["Enums"]["direction"] | null
          entry_price?: number | null
          id?: string
          published_signal_id?: string | null
          rationale?: string | null
          rationale_beginner?: string | null
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          rule?: string | null
          source_id?: string | null
          source_ref?: string | null
          status?: Database["public"]["Enums"]["candidate_status"]
          stop_loss?: number | null
          timeframe?: Database["public"]["Enums"]["timeframe"] | null
          tp1?: number | null
          tp2?: number | null
          tp3?: number | null
          updated_at?: string
          vet_notes?: Json | null
          vetted_at?: string | null
        }
        Update: {
          ai_approved_at?: string | null
          ai_approved_by?: string | null
          ai_attempts?: number
          ai_edited_at?: string | null
          ai_edited_by?: string | null
          ai_enriched?: boolean
          ai_facts?: Json | null
          ai_failures?: NonNullable<Json>
          ai_next_at?: string | null
          ai_status?: string
          ai_text?: string | null
          ai_until?: string | null
          ai_version?: number | null
          asset_id?: string | null
          atr?: number | null
          candle_open_time?: string | null
          created_at?: string
          direction?: Database["public"]["Enums"]["direction"] | null
          entry_price?: number | null
          id?: string
          published_signal_id?: string | null
          rationale?: string | null
          rationale_beginner?: string | null
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          rule?: string | null
          source_id?: string | null
          source_ref?: string | null
          status?: Database["public"]["Enums"]["candidate_status"]
          stop_loss?: number | null
          timeframe?: Database["public"]["Enums"]["timeframe"] | null
          tp1?: number | null
          tp2?: number | null
          tp3?: number | null
          updated_at?: string
          vet_notes?: Json | null
          vetted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "signal_candidates_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signal_candidates_published_signal_id_fkey"
            columns: ["published_signal_id"]
            isOneToOne: false
            referencedRelation: "results_equity_curve"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "signal_candidates_published_signal_id_fkey"
            columns: ["published_signal_id"]
            isOneToOne: false
            referencedRelation: "results_scope"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "signal_candidates_published_signal_id_fkey"
            columns: ["published_signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signal_candidates_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_events: {
        Row: {
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["signal_event_kind"]
          note: string | null
          occurred_at: string
          price: number | null
          signal_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: Database["public"]["Enums"]["signal_event_kind"]
          note?: string | null
          occurred_at?: string
          price?: number | null
          signal_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["signal_event_kind"]
          note?: string | null
          occurred_at?: string
          price?: number | null
          signal_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "signal_events_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "results_equity_curve"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "signal_events_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "results_scope"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "signal_events_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_gate_reports: {
        Row: {
          by_slice: NonNullable<Json>
          created_at: string
          fail_performance: NonNullable<Json>
          failed: number
          id: string
          note: string
          pass_performance: NonNullable<Json>
          passed: number
          reasons: NonNullable<Json>
          scope: string
          total: number
        }
        ComputedFields: never
        Insert: {
          by_slice: NonNullable<Json>
          created_at?: string
          fail_performance: NonNullable<Json>
          failed: number
          id?: string
          note?: string
          pass_performance: NonNullable<Json>
          passed: number
          reasons: NonNullable<Json>
          scope: string
          total: number
        }
        Update: {
          by_slice?: NonNullable<Json>
          created_at?: string
          fail_performance?: NonNullable<Json>
          failed?: number
          id?: string
          note?: string
          pass_performance?: NonNullable<Json>
          passed?: number
          reasons?: NonNullable<Json>
          scope?: string
          total?: number
        }
        Relationships: []
      }
      signal_marks: {
        Row: {
          candle_open_time: string
          observed_at: string | null
          price: number
          signal_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          candle_open_time: string
          observed_at?: string | null
          price: number
          signal_id: string
          updated_at?: string
        }
        Update: {
          candle_open_time?: string
          observed_at?: string | null
          price?: number
          signal_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "signal_marks_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: true
            referencedRelation: "results_equity_curve"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "signal_marks_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: true
            referencedRelation: "results_scope"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "signal_marks_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: true
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_outcome_evidence: {
        Row: {
          cutoff: string | null
          published_at: string
          reason: string | null
          required_from: string | null
          required_until: string | null
          signal_id: string
          verified_through: string | null
        }
        ComputedFields: never
        Insert: {
          cutoff?: string | null
          published_at: string
          reason?: string | null
          required_from?: string | null
          required_until?: string | null
          signal_id: string
          verified_through?: string | null
        }
        Update: {
          cutoff?: string | null
          published_at?: string
          reason?: string | null
          required_from?: string | null
          required_until?: string | null
          signal_id?: string
          verified_through?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "signal_outcome_evidence_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: true
            referencedRelation: "results_equity_curve"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "signal_outcome_evidence_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: true
            referencedRelation: "results_scope"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "signal_outcome_evidence_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: true
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_sources: {
        Row: {
          signal_id: string
          source_id: string
        }
        ComputedFields: never
        Insert: {
          signal_id: string
          source_id: string
        }
        Update: {
          signal_id?: string
          source_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "signal_sources_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "results_equity_curve"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "signal_sources_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "results_scope"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "signal_sources_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signal_sources_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      signals: {
        Row: {
          ai_attempts: number
          ai_enriched: boolean
          asset_id: string
          candidate_id: string | null
          close_note: string | null
          close_text: string | null
          close_text_approved_at: string | null
          close_text_approved_by: string | null
          close_text_attempts: number
          close_text_draft: string | null
          close_text_edited_at: string | null
          close_text_edited_by: string | null
          close_text_facts: Json | null
          close_text_failures: NonNullable<Json>
          close_text_next_at: string | null
          close_text_note: string | null
          close_text_status: string
          close_text_until: string | null
          close_text_version: number | null
          closed_at: string | null
          created_at: string
          direction: Database["public"]["Enums"]["direction"]
          entry_price: number
          entry_reached_at: string | null
          expires_at: string | null
          explanation_attempts: number
          explanation_edited_at: string | null
          explanation_edited_by: string | null
          explanation_failures: NonNullable<Json>
          explanation_status: string
          explanation_text: string | null
          explanation_version: number | null
          facts: Json | null
          highest_tp: number
          id: string
          is_sample: boolean
          last_checked_candle: string | null
          market_data_pending_reason: string | null
          provenance: string
          published_at: string
          reason: string | null
          reason_beginner: string | null
          reason_version: number | null
          result_pct: number | null
          result_r: number | null
          reward_to_risk: number | null
          rule: string | null
          status: Database["public"]["Enums"]["signal_status"]
          stop_loss: number
          timeframe: Database["public"]["Enums"]["timeframe"]
          tp1: number
          tp2: number | null
          tp3: number | null
          updated_at: string
          signal_levels_problem: string | null
        }
        ComputedFields: "signal_levels_problem"
        Insert: {
          ai_attempts?: number
          ai_enriched?: boolean
          asset_id: string
          candidate_id?: string | null
          close_note?: string | null
          close_text?: string | null
          close_text_approved_at?: string | null
          close_text_approved_by?: string | null
          close_text_attempts?: number
          close_text_draft?: string | null
          close_text_edited_at?: string | null
          close_text_edited_by?: string | null
          close_text_facts?: Json | null
          close_text_failures?: NonNullable<Json>
          close_text_next_at?: string | null
          close_text_note?: string | null
          close_text_status?: string
          close_text_until?: string | null
          close_text_version?: number | null
          closed_at?: string | null
          created_at?: string
          direction: Database["public"]["Enums"]["direction"]
          entry_price: number
          entry_reached_at?: string | null
          expires_at?: string | null
          explanation_attempts?: number
          explanation_edited_at?: string | null
          explanation_edited_by?: string | null
          explanation_failures?: NonNullable<Json>
          explanation_status?: string
          explanation_text?: string | null
          explanation_version?: number | null
          facts?: Json | null
          highest_tp?: number
          id?: string
          is_sample?: boolean
          last_checked_candle?: string | null
          market_data_pending_reason?: string | null
          provenance?: string
          published_at?: string
          reason?: string | null
          reason_beginner?: string | null
          reason_version?: number | null
          result_pct?: number | null
          result_r?: number | null
          reward_to_risk?: number | null
          rule?: string | null
          status?: Database["public"]["Enums"]["signal_status"]
          stop_loss: number
          timeframe: Database["public"]["Enums"]["timeframe"]
          tp1: number
          tp2?: number | null
          tp3?: number | null
          updated_at?: string
        }
        Update: {
          ai_attempts?: number
          ai_enriched?: boolean
          asset_id?: string
          candidate_id?: string | null
          close_note?: string | null
          close_text?: string | null
          close_text_approved_at?: string | null
          close_text_approved_by?: string | null
          close_text_attempts?: number
          close_text_draft?: string | null
          close_text_edited_at?: string | null
          close_text_edited_by?: string | null
          close_text_facts?: Json | null
          close_text_failures?: NonNullable<Json>
          close_text_next_at?: string | null
          close_text_note?: string | null
          close_text_status?: string
          close_text_until?: string | null
          close_text_version?: number | null
          closed_at?: string | null
          created_at?: string
          direction?: Database["public"]["Enums"]["direction"]
          entry_price?: number
          entry_reached_at?: string | null
          expires_at?: string | null
          explanation_attempts?: number
          explanation_edited_at?: string | null
          explanation_edited_by?: string | null
          explanation_failures?: NonNullable<Json>
          explanation_status?: string
          explanation_text?: string | null
          explanation_version?: number | null
          facts?: Json | null
          highest_tp?: number
          id?: string
          is_sample?: boolean
          last_checked_candle?: string | null
          market_data_pending_reason?: string | null
          provenance?: string
          published_at?: string
          reason?: string | null
          reason_beginner?: string | null
          reason_version?: number | null
          result_pct?: number | null
          result_r?: number | null
          reward_to_risk?: number | null
          rule?: string | null
          status?: Database["public"]["Enums"]["signal_status"]
          stop_loss?: number
          timeframe?: Database["public"]["Enums"]["timeframe"]
          tp1?: number
          tp2?: number | null
          tp3?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "signals_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signals_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "review_queue"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "signals_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "signal_candidates"
            referencedColumns: ["id"]
          },
        ]
      }
      sources: {
        Row: {
          category: string | null
          created_at: string
          etag: string | null
          id: string
          is_active: boolean
          kind: string
          last_modified: string | null
          last_polled_at: string | null
          name: string
          poll_interval_minutes: number
          trust_tier: number
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          etag?: string | null
          id?: string
          is_active?: boolean
          kind: string
          last_modified?: string | null
          last_polled_at?: string | null
          name: string
          poll_interval_minutes?: number
          trust_tier?: number
          updated_at?: string
          url?: string | null
        }
        Update: {
          category?: string | null
          created_at?: string
          etag?: string | null
          id?: string
          is_active?: boolean
          kind?: string
          last_modified?: string | null
          last_polled_at?: string | null
          name?: string
          poll_interval_minutes?: number
          trust_tier?: number
          updated_at?: string
          url?: string | null
        }
        Relationships: []
      }
      tier_intervals: {
        Row: {
          minutes: number
          tier: number
        }
        ComputedFields: never
        Insert: {
          minutes: number
          tier: number
        }
        Update: {
          minutes?: number
          tier?: number
        }
        Relationships: []
      }
      us_market_early_closes: {
        Row: {
          close_time: string
          day: string
          name: string
        }
        ComputedFields: never
        Insert: {
          close_time: string
          day: string
          name: string
        }
        Update: {
          close_time?: string
          day?: string
          name?: string
        }
        Relationships: []
      }
      us_market_holidays: {
        Row: {
          day: string
          name: string
        }
        ComputedFields: never
        Insert: {
          day: string
          name: string
        }
        Update: {
          day?: string
          name?: string
        }
        Relationships: []
      }
      user_markets: {
        Row: {
          asset_class: Database["public"]["Enums"]["asset_class"]
          created_at: string
          id: string
          position: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          asset_class: Database["public"]["Enums"]["asset_class"]
          created_at?: string
          id?: string
          position?: number
          user_id: string
        }
        Update: {
          asset_class?: Database["public"]["Enums"]["asset_class"]
          created_at?: string
          id?: string
          position?: number
          user_id?: string
        }
        Relationships: []
      }
      user_platforms: {
        Row: {
          created_at: string
          id: string
          platform_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          platform_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          platform_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_platforms_platform_id_fkey"
            columns: ["platform_id"]
            isOneToOne: false
            referencedRelation: "platforms"
            referencedColumns: ["id"]
          },
        ]
      }
      vetting_settings: {
        Row: {
          asset_class: Database["public"]["Enums"]["asset_class"] | null
          created_at: string
          id: string
          key: string
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          asset_class?: Database["public"]["Enums"]["asset_class"] | null
          created_at?: string
          id?: string
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          asset_class?: Database["public"]["Enums"]["asset_class"] | null
          created_at?: string
          id?: string
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      watchlist_items: {
        Row: {
          asset_id: string
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          asset_id: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          asset_id?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "watchlist_items_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      ai_requests_per_day: {
        Row: {
          day: string | null
          kind: string | null
          model: string | null
          ok: number | null
          rate_limited: number | null
          requests: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      journal_summary: {
        Row: {
          closed: number | null
          date_from: string | null
          date_to: string | null
          final_exit_n: number | null
          final_exit_total_r: number | null
          first_target_count: number | null
          first_target_rate: number | null
          short_record: boolean | null
          total_r: number | null
          trades: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      journal_view: {
        Row: {
          asset_class: string | null
          closed_at: string | null
          created_at: string | null
          direction: string | null
          entry_price: number | null
          final_exit_r: number | null
          highest_tp: number | null
          id: string | null
          is_closed: boolean | null
          note: string | null
          outcome_r: number | null
          signal_id: string | null
          status: string | null
          stop_loss: number | null
          symbol: string | null
          timeframe: string | null
          tp1: number | null
          tp2: number | null
          tp3: number | null
          updated_at: string | null
          user_result_r: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "journal_entries_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "results_equity_curve"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "journal_entries_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "results_scope"
            referencedColumns: ["signal_id"]
          },
          {
            foreignKeyName: "journal_entries_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signals"
            referencedColumns: ["id"]
          },
        ]
      }
      live_record: {
        Row: {
          avg_r_final_exit: number | null
          closed_count: number | null
          date_from: string | null
          date_to: string | null
          max_drawdown_r: number | null
          net_r_final_exit: number | null
          no_losses: boolean | null
          profit_factor: number | null
          target: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      operator_outcome_status: {
        Row: {
          oldest_unresolved_signal: Json | null
          unresolved_signals: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      operator_status: {
        Row: {
          alert_attempts: Json | null
          alerts_waiting: number | null
          circuit_breaker_tripped: string | null
          consecutive_failures: number | null
          database_size: string | null
          duration: string | null
          finished_at: string | null
          gemini_requests_today: number | null
          last_backup: string | null
          last_breaker_reason: string | null
          last_candle_by_market: Json | null
          last_pipeline_call: string | null
          last_pipeline_success: string | null
          last_self_check: string | null
          last_self_check_ok: boolean | null
          observed_at: string | null
          outcome: string | null
          pipeline_calls_today: number | null
          publishing_paused: string | null
          push_delivery_percent_24h: number | null
          request_id: number | null
          run_id: string | null
          scheduled_jobs: Json | null
          signals_today: number | null
          stages: Json | null
          started_at: string | null
          text_queue: number | null
          timeouts_today: number | null
          transport: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      pipeline_failure_streak: {
        Row: {
          failures: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      pipeline_job_health: {
        Row: {
          name: string | null
          state: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      pipeline_timeout_report: {
        Row: {
          answered: number | null
          calls: number | null
          day: string | null
          timed_out: number | null
          timed_out_percent: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      push_delivery_report: {
        Row: {
          delivered: number | null
          enqueued: number | null
          errors: string | null
          expo_accepted: number | null
          failed: number | null
          in_progress: number | null
          kind: Database["public"]["Enums"]["notification_kind"] | null
          log_status: string | null
          notification_id: string | null
          permanent_failure: number | null
          phones: number | null
          provider_handoff: number | null
          retries_exhausted: number | null
          sent_at: string | null
          title: string | null
          unknown_outcome: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      results_equity_curve: {
        Row: {
          closed_at: string | null
          cumulative_r_final_exit: number | null
          cumulative_r_rule: number | null
          final_r: number | null
          n: number | null
          rule: string | null
          rule_r: number | null
          signal_id: string | null
          timeframe: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      results_scope: {
        Row: {
          asset_class: string | null
          closed_at: string | null
          entered: boolean | null
          final_r: number | null
          first_target: boolean | null
          is_trade: boolean | null
          published_at: string | null
          rule: string | null
          rule_r: number | null
          signal_id: string | null
          status: string | null
          timeframe: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      results_strict: {
        Row: {
          asset_class: string | null
          avg_r: number | null
          avg_r_final_exit: number | null
          closed_count: number | null
          closed_from: string | null
          closed_to: string | null
          date_from: string | null
          date_to: string | null
          expired_count: number | null
          losses: number | null
          losses_final_exit: number | null
          max_drawdown_r: number | null
          net_r: number | null
          net_r_final_exit: number | null
          no_losses: boolean | null
          period: string | null
          profit_factor: number | null
          short_record: boolean | null
          strict_n: number | null
          win: string | null
          win_rate: number | null
          wins: number | null
          wins_final_exit: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      results_summary: {
        Row: {
          avg_r_final_exit: number | null
          avg_r_rule: number | null
          cancelled_count: number | null
          date_from: string | null
          date_to: string | null
          dimension: string | null
          expired_count: number | null
          first_target_count: number | null
          first_target_rate: number | null
          key: string | null
          losses_final_exit: number | null
          max_drawdown_r: number | null
          n: number | null
          net_r_final_exit: number | null
          never_entered_count: number | null
          no_losses: boolean | null
          profit_factor: number | null
          short_record: boolean | null
          wins_final_exit: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      review_queue: {
        Row: {
          candle_open_time: string | null
          direction: Database["public"]["Enums"]["direction"] | null
          entry_price: number | null
          id: string | null
          rationale: string | null
          reward_to_risk_tp2: number | null
          rule: string | null
          stop_loss: number | null
          symbol: string | null
          timeframe: Database["public"]["Enums"]["timeframe"] | null
          tp1: number | null
          tp2: number | null
          tp3: number | null
          vetted_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      rule_lessons_current: {
        Row: {
          body: string | null
          reading_minutes: number | null
          rule: string | null
          title: string | null
          version: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      signal_history: {
        Row: {
          change: Json | null
          id: string | null
          kind: string | null
          occurred_at: string | null
          price: number | null
          signal_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      signal_performance: {
        Row: {
          asset_class: string | null
          avg_hours_in_trade: number | null
          avg_r: number | null
          cancelled_before_entry: number | null
          direction: string | null
          entered: number | null
          expired: number | null
          net_r: number | null
          published: number | null
          reached_tp1: number | null
          reached_tp2: number | null
          reached_tp3: number | null
          rule: string | null
          stopped_out: number | null
          symbol: string | null
          timeframe: string | null
          tp1_rate_pct: number | null
          waiting_for_entry: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      signal_stats: {
        Row: {
          asset_class: string | null
          avg_r: number | null
          closed_count: number | null
          expired_count: number | null
          losses: number | null
          net_r: number | null
          period: string | null
          symbol: string | null
          win_rate: number | null
          wins: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      signal_stats_global: {
        Row: {
          asset_class: string | null
          avg_r: number | null
          closed_count: number | null
          expired_count: number | null
          losses: number | null
          net_r: number | null
          period: string | null
          symbol: string | null
          win_rate: number | null
          wins: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      weekly_summary: {
        Row: {
          closed_last_7_days: number | null
          closed_signals: number | null
          dimension: string | null
          key: string | null
          profit_factor: number | null
          recommend_pause: boolean | null
          strict_net_r: number | null
          strict_net_r_last_7_days: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      accept_candle_response: {
        Args: {
          p_arrived: string
          p_asset: string
          p_body: Json
          p_provider: string
          p_sent: string
          p_symbol: string
          p_tf: Database["public"]["Enums"]["timeframe"]
        }
        Returns: number
      }
      accept_terms: { Args: { p_version: string }; Returns: undefined }
      account_preferences: {
        Args: { p_expected?: number; p_patch?: Json }
        Returns: Json
      }
      activate_terms: {
        Args: { p_documents: Json; p_version: string }
        Returns: undefined
      }
      active_ai_prompt: {
        Args: { p_key: string }
        Returns: {
          text: string
          version: number
        }[]
      }
      active_rule_explainer: { Args: { p_rule: string }; Returns: Json }
      alert_setting: {
        Args: {
          p_class?: Database["public"]["Enums"]["asset_class"]
          p_key: string
        }
        Returns: number
      }
      announce_market_closes: { Args: { p_at?: string }; Returns: number }
      app_status: { Args: Record<PropertyKey, never>; Returns: Json }
      approve_candidate: {
        Args: { p_id: string; p_reviewer: string }
        Returns: undefined
      }
      assert_credit_budget: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      asset_cache_ttl: {
        Args: { p_class: Database["public"]["Enums"]["asset_class"] }
        Returns: number
      }
      asset_data_unavailable: {
        Args: { p_asset: string; p_at?: string }
        Returns: boolean
      }
      asset_needs_refresh: { Args: { p_asset_id: string }; Returns: boolean }
      atr_last: {
        Args: { c: number[]; h: number[]; l: number[]; n?: number }
        Returns: number
      }
      audited_signal_change: {
        Args: {
          p_changes: Json
          p_reason: string
          p_signal: string
          p_who: string
        }
        Returns: undefined
      }
      audited_signal_delete: {
        Args: { p_reason: string; p_signal: string; p_who: string }
        Returns: undefined
      }
      audited_signal_result_change: {
        Args: {
          p_changes: Json
          p_reason: string
          p_signal: string
          p_who: string
        }
        Returns: undefined
      }
      backfill_market_order: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      begin_push_enrollment: {
        Args: {
          p_capability: string
          p_expected: string
          p_installation: string
          p_platform: string
          p_token: string
        }
        Returns: string
      }
      build_candidate_facts: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["signal_candidates"]["Row"],
            Database["public"]["Tables"]["signal_candidates"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      build_derived_4h: { Args: { p_asset: string }; Returns: number }
      build_levels: {
        Args: {
          atr: number
          entry: number
          side: Database["public"]["Enums"]["direction"]
        }
        Returns: Database["public"]["CompositeTypes"]["rule_signal"]
        SetofOptions: {
          from: "*"
          to: "rule_signal"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      candle_is_due: {
        Args: {
          p_asset: string
          p_tf: Database["public"]["Enums"]["timeframe"]
        }
        Returns: boolean
      }
      candle_outcome: {
        Args: {
          p_dir: Database["public"]["Enums"]["direction"]
          p_entered: boolean
          p_entry: number
          p_high: number
          p_low: number
          p_stop: number
          p_tp_reached: number
          p_tp1: number
          p_tp2: number
          p_tp3: number
        }
        Returns: Json
      }
      check_database_size: { Args: Record<PropertyKey, never>; Returns: number }
      check_egress_guard: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      check_live_entries: { Args: Record<PropertyKey, never>; Returns: number }
      circuit_auto_recover: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      circuit_check: { Args: Record<PropertyKey, never>; Returns: string }
      circuit_reason: { Args: Record<PropertyKey, never>; Returns: string }
      circuit_reason_self_clears: {
        Args: { p_reason: string }
        Returns: boolean
      }
      close_out_explanations: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      close_signal: {
        Args: {
          p_at: string
          p_exit: number
          p_id: string
          p_kind: Database["public"]["Enums"]["signal_event_kind"]
          p_note: string
          p_status: Database["public"]["Enums"]["signal_status"]
          p_write_event?: boolean
        }
        Returns: undefined
      }
      close_signal_manual: {
        Args: {
          p_id: string
          p_price: number
          p_reason: string
          p_reviewer: string
        }
        Returns: undefined
      }
      close_signals_at_market_close: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      collect_candidates: { Args: Record<PropertyKey, never>; Returns: number }
      complete_push_enrollment: {
        Args: {
          p_capability: string
          p_expected: string
          p_id: string
          p_installation: string
          p_proof: string
          p_token: string
        }
        Returns: string
      }
      current_legal: {
        Args: Record<PropertyKey, never>
        Returns: {
          kind: string
          sections: Json
          title: string
          updated_label: string
          version: string
        }[]
      }
      daily_credit_estimate: {
        Args: Record<PropertyKey, never>
        Returns: {
          assets: number
          credits: number
          credits_per_asset: number
          grp: string
          tier1: boolean
        }[]
      }
      daily_self_check: { Args: Record<PropertyKey, never>; Returns: boolean }
      deactivate_dead_assets: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      delete_my_account: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      detect_event_alerts: { Args: { p_at?: string }; Returns: number }
      detect_move_alerts: { Args: { p_at?: string }; Returns: number }
      dispatch_operator_alerts: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      dispatch_pending_pushes: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      edit_explanation: {
        Args: { p_id: string; p_kind: string; p_text: string; p_who: string }
        Returns: undefined
      }
      ema_series: { Args: { n: number; vals: number[] }; Returns: number[] }
      export_my_data: { Args: Record<PropertyKey, never>; Returns: Json }
      fence_pipeline_observation: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      fetch_news: { Args: Record<PropertyKey, never>; Returns: undefined }
      first_signal_session_close: {
        Args: { p_class: string; p_kind: string; p_published: string }
        Returns: string
      }
      gate_check: {
        Args: {
          c: number[]
          h: number[]
          l: number[]
          p_rule: string
          p_side: Database["public"]["Enums"]["direction"]
          v: number[]
        }
        Returns: string
      }
      gate_replay_report: { Args: Record<PropertyKey, never>; Returns: number }
      get_secret: { Args: { p_name: string }; Returns: string }
      in_maintenance: { Args: Record<PropertyKey, never>; Returns: boolean }
      ingest_candles: { Args: Record<PropertyKey, never>; Returns: undefined }
      invoke_run_pipeline: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      is_weekend_forex_bar: {
        Args: {
          p_class: Database["public"]["Enums"]["asset_class"]
          p_open: string
          p_tf: Database["public"]["Enums"]["timeframe"]
        }
        Returns: boolean
      }
      last_market_close: {
        Args: { p_at: string; p_class: string; p_kind: string }
        Returns: string
      }
      lesson_level: { Args: { text_in: string }; Returns: string }
      lesson_word_count: {
        Args: { p_body: string; p_sections: Json }
        Returns: number
      }
      local_to_utc: {
        Args: { p_date: string; p_time: string; p_tz: string }
        Returns: string
      }
      lock_push_installation: {
        Args: { p_capability: string; p_installation: string }
        Returns: {
          generation: string
          id: string
          issued_at: string
          issued_by: string | null
          last_action: string | null
          previous_generation: string | null
          verifier: string
        }
        SetofOptions: {
          from: "*"
          to: "push_installations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      lock_terms_shared: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      market_bar_close: {
        Args: {
          p_class: string
          p_kind: string
          p_open: string
          p_tf: Database["public"]["Enums"]["timeframe"]
        }
        Returns: string
      }
      market_data_state: {
        Args: Record<PropertyKey, never>
        Returns: {
          asset_id: string
          data_unavailable: boolean
          market_open: boolean
        }[]
      }
      market_is_open: {
        Args: { asset_class: string; at?: string }
        Returns: boolean
      }
      market_open_at: {
        Args: { at: string; p_class: string; p_kind: string }
        Returns: boolean
      }
      new_push_installation: { Args: Record<PropertyKey, never>; Returns: Json }
      next_candle_slot: {
        Args: {
          p_asset: string
          p_tf: Database["public"]["Enums"]["timeframe"]
        }
        Returns: string
      }
      next_observed_bar: {
        Args: {
          p_at: string
          p_class: string
          p_kind: string
          p_tf: Database["public"]["Enums"]["timeframe"]
        }
        Returns: string
      }
      operator_checks: { Args: Record<PropertyKey, never>; Returns: number }
      parse_binance: { Args: { body: Json }; Returns: Json }
      parse_bybit: { Args: { body: Json }; Returns: Json }
      parse_gate: { Args: { body: Json }; Returns: Json }
      parse_twelvedata: { Args: { body: Json }; Returns: Json }
      passes_confirmation: {
        Args: {
          c: number[]
          h: number[]
          l: number[]
          p_rule: string
          p_side: Database["public"]["Enums"]["direction"]
          v: number[]
        }
        Returns: boolean
      }
      pause_provider: {
        Args: { minutes: number; p_provider: string; reason: string }
        Returns: undefined
      }
      perf_json: { Args: { p_ids: string[] }; Returns: Json }
      pipeline_finish: {
        Args: { p_optional: Json; p_run: string }
        Returns: string
      }
      pipeline_stage: {
        Args: { p_run: string; p_stage: string }
        Returns: boolean
      }
      pipeline_start: { Args: { p_run: string }; Returns: boolean }
      process_feed_response: {
        Args: {
          p_content: string
          p_headers?: Json
          p_source_id: string
          p_status_code: number
        }
        Returns: number
      }
      prune_candles: { Args: Record<PropertyKey, never>; Returns: undefined }
      prune_logs: { Args: Record<PropertyKey, never>; Returns: Json }
      publish_approved: { Args: Record<PropertyKey, never>; Returns: number }
      publish_gate: { Args: { p_id: string }; Returns: string }
      publish_gate_at: { Args: { p_at: string; p_id: string }; Returns: string }
      push_binding_ack: {
        Args: {
          p_action: string
          p_capability: string
          p_expected: string
          p_installation: string
        }
        Returns: string
      }
      queue_alert_notifications: {
        Args: {
          p_alert_id: string
          p_classes: Database["public"]["Enums"]["asset_class"][]
        }
        Returns: number
      }
      quiet_market_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      r_multiple: {
        Args: {
          p_dir: Database["public"]["Enums"]["direction"]
          p_entry: number
          p_exit: number
          p_stop: number
        }
        Returns: number
      }
      raise_operator_alert: {
        Args: {
          p_kind: string
          p_severity?: string
          p_text: string
          p_window?: string
        }
        Returns: number
      }
      reading_minutes_for: { Args: { p_words: number }; Returns: number }
      reconcile_pipeline_requests: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      reconcile_push_deliveries: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      record_provider_call: {
        Args: { p_alert_msg?: string; p_credits?: number; p_provider: string }
        Returns: boolean
      }
      refresh_asset_quote: { Args: { p_asset_id: string }; Returns: undefined }
      refresh_candidate_facts: { Args: { p_id: string }; Returns: undefined }
      refresh_quotes: { Args: Record<PropertyKey, never>; Returns: undefined }
      refresh_signal_marks: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      refresh_staleness: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      regenerate_explanation: {
        Args: { p_id: string; p_kind: string }
        Returns: undefined
      }
      reject_candidate: {
        Args: { p_id: string; p_reason: string; p_reviewer: string }
        Returns: undefined
      }
      report_app_error: {
        Args: {
          p_message: string
          p_platform?: string
          p_screen?: string
          p_stack?: string
          p_version?: string
        }
        Returns: undefined
      }
      reserve_credits: {
        Args: { p_provider: string; p_tier?: number; wanted: number }
        Returns: number
      }
      reserve_push_challenge: {
        Args: {
          p_digest: string
          p_id: string
          p_owner: string
          p_token: string
        }
        Returns: boolean
      }
      results_metrics: { Args: { trades: Json }; Returns: Json }
      retention_keep: {
        Args: { p_emergency?: boolean; p_key: string }
        Returns: number
      }
      revoke_push_binding: {
        Args: {
          p_capability: string
          p_expected: string
          p_installation: string
        }
        Returns: string
      }
      rule_breakout: {
        Args: { c: number[]; h: number[]; l: number[]; tf_label: string }
        Returns: Database["public"]["CompositeTypes"]["rule_signal"]
        SetofOptions: {
          from: "*"
          to: "rule_signal"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rule_ema_cross: {
        Args: { c: number[]; h: number[]; l: number[]; tf_label: string }
        Returns: Database["public"]["CompositeTypes"]["rule_signal"]
        SetofOptions: {
          from: "*"
          to: "rule_signal"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      run_alert_detector: { Args: { p_at?: string }; Returns: number }
      run_retention: { Args: { p_emergency?: boolean }; Returns: Json }
      safe_failure_history: { Args: { history: Json }; Returns: Json }
      signal_levels_problem: {
        Args: {
          s: Omit<
            Database["public"]["Tables"]["signals"]["Row"],
            Database["public"]["Tables"]["signals"]["ComputedFields"]
          >
        }
        Returns: string
      }
      signal_override_open: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      store_finnhub_stock_quote: {
        Args: {
          p_arrived: string
          p_asset: string
          p_change: number
          p_price: number
          p_symbol: string
          p_timestamp: number
        }
        Returns: boolean
      }
      store_news: { Args: Record<PropertyKey, never>; Returns: undefined }
      submit_ready_pushes: { Args: Record<PropertyKey, never>; Returns: number }
      terms_eligible: { Args: Record<PropertyKey, never>; Returns: boolean }
      terms_eligible_for: { Args: { u: string }; Returns: boolean }
      terms_status: { Args: Record<PropertyKey, never>; Returns: Json }
      tf_interval: {
        Args: { tf: Database["public"]["Enums"]["timeframe"] }
        Returns: string
      }
      timeframe_label: {
        Args: { tf: Database["public"]["Enums"]["timeframe"] }
        Returns: string
      }
      track_outcomes: { Args: Record<PropertyKey, never>; Returns: number }
      trim_old_candles: { Args: Record<PropertyKey, never>; Returns: number }
      trip_circuit_breaker: { Args: { p_reason: string }; Returns: undefined }
      upsert_candles: {
        Args: {
          p_asset: string
          p_rows: Json
          p_source: string
          p_tf: Database["public"]["Enums"]["timeframe"]
        }
        Returns: number
      }
      upsert_external_quote_and_candidate: {
        Args: {
          p_asset_id: string
          p_change_pct?: number
          p_direction?: Database["public"]["Enums"]["direction"]
          p_price: number
          p_rationale?: string
          p_rule?: string
        }
        Returns: string
      }
      valid_terms_version: { Args: { v: string }; Returns: boolean }
      vet_candidate: { Args: { p_id: string }; Returns: string }
      vet_pending: { Args: Record<PropertyKey, never>; Returns: number }
      vet_setting: {
        Args: {
          p_class: Database["public"]["Enums"]["asset_class"]
          p_key: string
        }
        Returns: number
      }
      vet_setting_bool: {
        Args: {
          p_class?: Database["public"]["Enums"]["asset_class"]
          p_key: string
        }
        Returns: boolean
      }
      weekly_review: { Args: Record<PropertyKey, never>; Returns: number }
      write_market_quote: {
        Args: {
          p_arrived: string
          p_asset: string
          p_change: number
          p_observed: string
          p_price: number
          p_source: string
        }
        Returns: boolean
      }
    }
    Enums: {
      asset_class: "crypto" | "forex" | "stock" | "index" | "commodity"
      candidate_status: "pending" | "accepted" | "rejected"
      direction: "buy" | "sell"
      notification_kind: "new_signal" | "signal_update" | "market_alert"
      signal_event_kind:
        | "published"
        | "tp1_hit"
        | "tp2_hit"
        | "tp3_hit"
        | "stopped"
        | "expired"
        | "cancelled"
        | "entry_reached"
        | "manual_closed"
        | "result_corrected"
      signal_status:
        | "active"
        | "tp1_hit"
        | "tp2_hit"
        | "tp3_hit"
        | "stopped"
        | "expired"
        | "cancelled"
      timeframe: "15m" | "1h" | "4h" | "1d"
    }
    CompositeTypes: {
      rule_signal: {
        direction: Database["public"]["Enums"]["direction"] | null
        entry: number | null
        stop: number | null
        tp1: number | null
        tp2: number | null
        tp3: number | null
        atr: number | null
        rationale: string | null
        rationale_beginner: string | null
      }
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
      asset_class: ["crypto", "forex", "stock", "index", "commodity"],
      candidate_status: ["pending", "accepted", "rejected"],
      direction: ["buy", "sell"],
      notification_kind: ["new_signal", "signal_update", "market_alert"],
      signal_event_kind: [
        "published",
        "tp1_hit",
        "tp2_hit",
        "tp3_hit",
        "stopped",
        "expired",
        "cancelled",
        "entry_reached",
        "manual_closed",
        "result_corrected",
      ],
      signal_status: [
        "active",
        "tp1_hit",
        "tp2_hit",
        "tp3_hit",
        "stopped",
        "expired",
        "cancelled",
      ],
      timeframe: ["15m", "1h", "4h", "1d"],
    },
  },
} as const
