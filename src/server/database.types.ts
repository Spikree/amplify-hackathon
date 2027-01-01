// This file was auto-generated. Do not edit.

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
      absences: {
        Row: {
          cancelled_at: string | null
          during: unknown
          id: string
          incident_id: string
          staff_id: string
          team_id: string
        }
        Insert: {
          cancelled_at?: string | null
          during: unknown
          id?: string
          incident_id: string
          staff_id: string
          team_id: string
        }
        Update: {
          cancelled_at?: string | null
          during?: unknown
          id?: string
          incident_id?: string
          staff_id?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "absences_team_id_incident_id_fkey"
            columns: ["team_id", "incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["team_id", "id"]
          },
          {
            foreignKeyName: "absences_team_id_staff_id_fkey"
            columns: ["team_id", "staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["team_id", "id"]
          },
        ]
      }
      assignments: {
        Row: {
          during: unknown
          shift_id: string
          staff_id: string
          team_id: string
        }
        Insert: {
          during: unknown
          shift_id: string
          staff_id: string
          team_id: string
        }
        Update: {
          during?: unknown
          shift_id?: string
          staff_id?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assignments_team_id_shift_id_during_fkey"
            columns: ["team_id", "shift_id", "during"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["team_id", "id", "during"]
          },
          {
            foreignKeyName: "assignments_team_id_staff_id_fkey"
            columns: ["team_id", "staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["team_id", "id"]
          },
        ]
      }
      events: {
        Row: {
          actor: string
          at: string
          id: number
          incident_id: string | null
          kind: string
          shift_id: string | null
          staff_id: string | null
          team_id: string
        }
        Insert: {
          actor: string
          at?: string
          id?: never
          incident_id?: string | null
          kind: string
          shift_id?: string | null
          staff_id?: string | null
          team_id: string
        }
        Update: {
          actor?: string
          at?: string
          id?: never
          incident_id?: string | null
          kind?: string
          shift_id?: string | null
          staff_id?: string | null
          team_id?: string
        }
        Relationships: []
      }
      incidents: {
        Row: {
          closed_at: string | null
          covered_at: string | null
          id: string
          opened_at: string
          team_id: string
        }
        Insert: {
          closed_at?: string | null
          covered_at?: string | null
          id?: string
          opened_at?: string
          team_id: string
        }
        Update: {
          closed_at?: string | null
          covered_at?: string | null
          id?: string
          opened_at?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "incidents_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      opening_hours: {
        Row: {
          closes: string
          opens: string
          team_id: string
          weekday: number
        }
        Insert: {
          closes: string
          opens: string
          team_id: string
          weekday: number
        }
        Update: {
          closes?: string
          opens?: string
          team_id?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "opening_hours_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      repair_changes: {
        Row: {
          from_staff_id: string | null
          repair_id: string
          shift_id: string
          team_id: string
          to_staff_id: string
        }
        Insert: {
          from_staff_id?: string | null
          repair_id: string
          shift_id: string
          team_id: string
          to_staff_id: string
        }
        Update: {
          from_staff_id?: string | null
          repair_id?: string
          shift_id?: string
          team_id?: string
          to_staff_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "repair_changes_team_id_from_staff_id_fkey"
            columns: ["team_id", "from_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["team_id", "id"]
          },
          {
            foreignKeyName: "repair_changes_team_id_repair_id_fkey"
            columns: ["team_id", "repair_id"]
            isOneToOne: false
            referencedRelation: "repairs"
            referencedColumns: ["team_id", "id"]
          },
          {
            foreignKeyName: "repair_changes_team_id_shift_id_fkey"
            columns: ["team_id", "shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["team_id", "id"]
          },
          {
            foreignKeyName: "repair_changes_team_id_to_staff_id_fkey"
            columns: ["team_id", "to_staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["team_id", "id"]
          },
        ]
      }
      repair_weeks: {
        Row: {
          base_version: number
          repair_id: string
          rota_week_id: string
          team_id: string
        }
        Insert: {
          base_version: number
          repair_id: string
          rota_week_id: string
          team_id: string
        }
        Update: {
          base_version?: number
          repair_id?: string
          rota_week_id?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "repair_weeks_team_id_repair_id_fkey"
            columns: ["team_id", "repair_id"]
            isOneToOne: false
            referencedRelation: "repairs"
            referencedColumns: ["team_id", "id"]
          },
          {
            foreignKeyName: "repair_weeks_team_id_rota_week_id_fkey"
            columns: ["team_id", "rota_week_id"]
            isOneToOne: false
            referencedRelation: "rota_weeks"
            referencedColumns: ["team_id", "id"]
          },
        ]
      }
      repairs: {
        Row: {
          applied_at: string | null
          created_at: string
          id: string
          incident_id: string
          proven_best: boolean
          status: string
          team_id: string
        }
        Insert: {
          applied_at?: string | null
          created_at?: string
          id?: string
          incident_id: string
          proven_best: boolean
          status?: string
          team_id: string
        }
        Update: {
          applied_at?: string | null
          created_at?: string
          id?: string
          incident_id?: string
          proven_best?: boolean
          status?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "repairs_team_id_incident_id_fkey"
            columns: ["team_id", "incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["team_id", "id"]
          },
        ]
      }
      responses: {
        Row: {
          gives_up_shift_id: string | null
          incident_id: string
          over_limits: boolean
          responded_at: string
          response: string
          shift_id: string
          staff_id: string
          team_id: string
        }
        Insert: {
          gives_up_shift_id?: string | null
          incident_id: string
          over_limits?: boolean
          responded_at?: string
          response: string
          shift_id: string
          staff_id: string
          team_id: string
        }
        Update: {
          gives_up_shift_id?: string | null
          incident_id?: string
          over_limits?: boolean
          responded_at?: string
          response?: string
          shift_id?: string
          staff_id?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "responses_team_id_gives_up_shift_id_fkey"
            columns: ["team_id", "gives_up_shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["team_id", "id"]
          },
          {
            foreignKeyName: "responses_team_id_incident_id_fkey"
            columns: ["team_id", "incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["team_id", "id"]
          },
          {
            foreignKeyName: "responses_team_id_shift_id_fkey"
            columns: ["team_id", "shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["team_id", "id"]
          },
          {
            foreignKeyName: "responses_team_id_staff_id_fkey"
            columns: ["team_id", "staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["team_id", "id"]
          },
        ]
      }
      rota_weeks: {
        Row: {
          id: string
          team_id: string
          version: number
          week_start: string
        }
        Insert: {
          id?: string
          team_id: string
          version?: number
          week_start: string
        }
        Update: {
          id?: string
          team_id?: string
          version?: number
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "rota_weeks_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      shift_extra_skills: {
        Row: {
          shift_id: string
          skill_id: string
          team_id: string
        }
        Insert: {
          shift_id: string
          skill_id: string
          team_id: string
        }
        Update: {
          shift_id?: string
          skill_id?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shift_extra_skills_team_id_shift_id_fkey"
            columns: ["team_id", "shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["team_id", "id"]
          },
          {
            foreignKeyName: "shift_extra_skills_team_id_skill_id_fkey"
            columns: ["team_id", "skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["team_id", "id"]
          },
        ]
      }
      shifts: {
        Row: {
          during: unknown
          id: string
          rota_week_id: string
          skill_id: string
          team_id: string
        }
        Insert: {
          during: unknown
          id?: string
          rota_week_id: string
          skill_id: string
          team_id: string
        }
        Update: {
          during?: unknown
          id?: string
          rota_week_id?: string
          skill_id?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shifts_team_id_rota_week_id_fkey"
            columns: ["team_id", "rota_week_id"]
            isOneToOne: false
            referencedRelation: "rota_weeks"
            referencedColumns: ["team_id", "id"]
          },
          {
            foreignKeyName: "shifts_team_id_skill_id_fkey"
            columns: ["team_id", "skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["team_id", "id"]
          },
        ]
      }
      skills: {
        Row: {
          id: string
          name: string
          team_id: string
        }
        Insert: {
          id?: string
          name: string
          team_id: string
        }
        Update: {
          id?: string
          name?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "skills_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      staff: {
        Row: {
          active: boolean
          contact_agreed_at: string | null
          display_name: string
          email: string | null
          id: string
          link_made_at: string | null
          link_token_hash: string | null
          max_week_minutes: number
          phone: string | null
          team_id: string
        }
        Insert: {
          active?: boolean
          contact_agreed_at?: string | null
          display_name: string
          email?: string | null
          id?: string
          link_made_at?: string | null
          link_token_hash?: string | null
          max_week_minutes: number
          phone?: string | null
          team_id: string
        }
        Update: {
          active?: boolean
          contact_agreed_at?: string | null
          display_name?: string
          email?: string | null
          id?: string
          link_made_at?: string | null
          link_token_hash?: string | null
          max_week_minutes?: number
          phone?: string | null
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_skills: {
        Row: {
          skill_id: string
          staff_id: string
          team_id: string
        }
        Insert: {
          skill_id: string
          staff_id: string
          team_id: string
        }
        Update: {
          skill_id?: string
          staff_id?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_skills_team_id_skill_id_fkey"
            columns: ["team_id", "skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["team_id", "id"]
          },
          {
            foreignKeyName: "staff_skills_team_id_staff_id_fkey"
            columns: ["team_id", "staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["team_id", "id"]
          },
        ]
      }
      staff_windows: {
        Row: {
          during: unknown
          id: string
          kind: string
          staff_id: string
          team_id: string
        }
        Insert: {
          during: unknown
          id?: string
          kind: string
          staff_id: string
          team_id: string
        }
        Update: {
          during?: unknown
          id?: string
          kind?: string
          staff_id?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_windows_team_id_staff_id_fkey"
            columns: ["team_id", "staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["team_id", "id"]
          },
        ]
      }
      team_invites: {
        Row: {
          created_at: string
          created_by: string
          expires_at: string
          id: string
          team_id: string
          token_hash: string
        }
        Insert: {
          created_at?: string
          created_by: string
          expires_at?: string
          id?: string
          team_id: string
          token_hash: string
        }
        Update: {
          created_at?: string
          created_by?: string
          expires_at?: string
          id?: string
          team_id?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_invites_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      team_managers: {
        Row: {
          team_id: string
          user_id: string
        }
        Insert: {
          team_id: string
          user_id: string
        }
        Update: {
          team_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_managers_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          created_at: string
          id: string
          max_week_minutes: number
          min_rest_minutes: number
          name: string
          staff_weeks_ahead: number
          timezone: string
        }
        Insert: {
          created_at?: string
          id?: string
          max_week_minutes?: number
          min_rest_minutes?: number
          name: string
          staff_weeks_ahead?: number
          timezone?: string
        }
        Update: {
          created_at?: string
          id?: string
          max_week_minutes?: number
          min_rest_minutes?: number
          name?: string
          staff_weeks_ahead?: number
          timezone?: string
        }
        Relationships: []
      }
      tries: {
        Row: {
          blocked_until: string | null
          blocks: number
          count: number
          counts_until: string
          forget_at: string
          key: string
        }
        Insert: {
          blocked_until?: string | null
          blocks?: number
          count?: number
          counts_until?: string
          forget_at?: string
          key: string
        }
        Update: {
          blocked_until?: string | null
          blocks?: number
          count?: number
          counts_until?: string
          forget_at?: string
          key?: string
        }
        Relationships: []
      }
      wanted_shifts: {
        Row: {
          incident_id: string
          shift_id: string
          team_id: string
        }
        Insert: {
          incident_id: string
          shift_id: string
          team_id: string
        }
        Update: {
          incident_id?: string
          shift_id?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wanted_shifts_team_id_incident_id_fkey"
            columns: ["team_id", "incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["team_id", "id"]
          },
          {
            foreignKeyName: "wanted_shifts_team_id_shift_id_fkey"
            columns: ["team_id", "shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["team_id", "id"]
          },
        ]
      }
    }
    Views: {
      recent_covers: {
        Row: {
          covers: number | null
          staff_id: string | null
          team_id: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      my_team_managers: {
        Args: never
        Returns: {
          email: string
          name: string
          user_id: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalAmplify">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
