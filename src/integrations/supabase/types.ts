export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1";
  };
  public: {
    Tables: {
      cart_items: {
        Row: {
          cart_id: string;
          created_at: string;
          id: string;
          menu_item_id: string;
          qty: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          cart_id: string;
          created_at?: string;
          id?: string;
          menu_item_id: string;
          qty: number;
          updated_at?: string;
        };
        Update: {
          cart_id?: string;
          created_at?: string;
          id?: string;
          menu_item_id?: string;
          qty?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "cart_items_cart_id_fkey";
            columns: ["cart_id"];
            isOneToOne: false;
            referencedRelation: "carts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cart_items_menu_item_id_fkey";
            columns: ["menu_item_id"];
            isOneToOne: false;
            referencedRelation: "menu_items";
            referencedColumns: ["id"];
          },
        ];
      };
      carts: {
        Row: {
          created_at: string;
          id: string;
          restaurant_id: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          restaurant_id: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          restaurant_id?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "carts_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      food_categories: {
        Row: {
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          slug: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name: string;
          slug: string;
          sort_order?: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          slug?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      menu_items: {
        Row: {
          category_id: string;
          created_at: string;
          description: string | null;
          id: string;
          image_url: string | null;
          is_available: boolean;
          is_veg: boolean;
          name: string;
          price: number;
          restaurant_id: string;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          category_id: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          image_url?: string | null;
          is_available?: boolean;
          is_veg?: boolean;
          name: string;
          price: number;
          restaurant_id: string;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          category_id?: string;
          created_at?: string;
          description?: string | null;
          id?: string;
          image_url?: string | null;
          is_available?: boolean;
          is_veg?: boolean;
          name?: string;
          price?: number;
          restaurant_id?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "menu_items_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "food_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_items_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      order_items: {
        Row: {
          description_snapshot: string | null;
          id: string;
          is_veg_snapshot: boolean;
          line_total: number;
          menu_item_id: string | null;
          name_snapshot: string;
          order_id: string;
          qty: number;
          sort_order: number;
          unit_price: number;
        };
        ComputedFields: never;
        Insert: {
          description_snapshot?: string | null;
          id?: string;
          is_veg_snapshot?: boolean;
          line_total: number;
          menu_item_id?: string | null;
          name_snapshot: string;
          order_id: string;
          qty: number;
          sort_order?: number;
          unit_price: number;
        };
        Update: {
          description_snapshot?: string | null;
          id?: string;
          is_veg_snapshot?: boolean;
          line_total?: number;
          menu_item_id?: string | null;
          name_snapshot?: string;
          order_id?: string;
          qty?: number;
          sort_order?: number;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: "order_items_menu_item_id_fkey";
            columns: ["menu_item_id"];
            isOneToOne: false;
            referencedRelation: "menu_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_items_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
        ];
      };
      order_status_history: {
        Row: {
          actor_role: Database["public"]["Enums"]["app_role"] | null;
          actor_user_id: string | null;
          created_at: string;
          from_status: Database["public"]["Enums"]["order_status"] | null;
          id: string;
          note: string | null;
          order_id: string;
          to_status: Database["public"]["Enums"]["order_status"];
        };
        ComputedFields: never;
        Insert: {
          actor_role?: Database["public"]["Enums"]["app_role"] | null;
          actor_user_id?: string | null;
          created_at?: string;
          from_status?: Database["public"]["Enums"]["order_status"] | null;
          id?: string;
          note?: string | null;
          order_id: string;
          to_status: Database["public"]["Enums"]["order_status"];
        };
        Update: {
          actor_role?: Database["public"]["Enums"]["app_role"] | null;
          actor_user_id?: string | null;
          created_at?: string;
          from_status?: Database["public"]["Enums"]["order_status"] | null;
          id?: string;
          note?: string | null;
          order_id?: string;
          to_status?: Database["public"]["Enums"]["order_status"];
        };
        Relationships: [
          {
            foreignKeyName: "order_status_history_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
        ];
      };
      orders: {
        Row: {
          address_city: string | null;
          address_label: string | null;
          address_line1: string;
          address_line2: string | null;
          address_pincode: string | null;
          cancel_reason: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          confirmed_at: string | null;
          coupon_code: string | null;
          customer_id: string;
          delivered_at: string | null;
          delivery_discount: number;
          delivery_fee: number;
          delivery_lat: number | null;
          delivery_lng: number | null;
          delivery_notes: string | null;
          id: string;
          idempotency_key: string;
          item_discount: number;
          order_number: string;
          out_for_delivery_at: string | null;
          payment_method: Database["public"]["Enums"]["payment_method"];
          payment_status: Database["public"]["Enums"]["payment_status"];
          picked_up_at: string | null;
          placed_at: string;
          preparing_at: string | null;
          ready_at: string | null;
          restaurant_id: string;
          status: Database["public"]["Enums"]["order_status"];
          subtotal: number;
          tax_amount: number;
          tax_rate_bps: number;
          total: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address_city?: string | null;
          address_label?: string | null;
          address_line1: string;
          address_line2?: string | null;
          address_pincode?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          confirmed_at?: string | null;
          coupon_code?: string | null;
          customer_id: string;
          delivered_at?: string | null;
          delivery_discount?: number;
          delivery_fee?: number;
          delivery_lat?: number | null;
          delivery_lng?: number | null;
          delivery_notes?: string | null;
          id?: string;
          idempotency_key: string;
          item_discount?: number;
          order_number?: string;
          out_for_delivery_at?: string | null;
          payment_method?: Database["public"]["Enums"]["payment_method"];
          payment_status?: Database["public"]["Enums"]["payment_status"];
          picked_up_at?: string | null;
          placed_at?: string;
          preparing_at?: string | null;
          ready_at?: string | null;
          restaurant_id: string;
          status?: Database["public"]["Enums"]["order_status"];
          subtotal: number;
          tax_amount?: number;
          tax_rate_bps?: number;
          total: number;
          updated_at?: string;
        };
        Update: {
          address_city?: string | null;
          address_label?: string | null;
          address_line1?: string;
          address_line2?: string | null;
          address_pincode?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          confirmed_at?: string | null;
          coupon_code?: string | null;
          customer_id?: string;
          delivered_at?: string | null;
          delivery_discount?: number;
          delivery_fee?: number;
          delivery_lat?: number | null;
          delivery_lng?: number | null;
          delivery_notes?: string | null;
          id?: string;
          idempotency_key?: string;
          item_discount?: number;
          order_number?: string;
          out_for_delivery_at?: string | null;
          payment_method?: Database["public"]["Enums"]["payment_method"];
          payment_status?: Database["public"]["Enums"]["payment_status"];
          picked_up_at?: string | null;
          placed_at?: string;
          preparing_at?: string | null;
          ready_at?: string | null;
          restaurant_id?: string;
          status?: Database["public"]["Enums"]["order_status"];
          subtotal?: number;
          tax_amount?: number;
          tax_rate_bps?: number;
          total?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "orders_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      page_views: {
        Row: {
          created_at: string;
          id: string;
          path: string;
          referrer_host: string | null;
          source: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          path: string;
          referrer_host?: string | null;
          source?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          path?: string;
          referrer_host?: string | null;
          source?: string;
        };
        Relationships: [];
      };
      restaurant_cuisines: {
        Row: {
          cuisine: string;
          restaurant_id: string;
        };
        ComputedFields: never;
        Insert: {
          cuisine: string;
          restaurant_id: string;
        };
        Update: {
          cuisine?: string;
          restaurant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "restaurant_cuisines_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      restaurant_members: {
        Row: {
          created_at: string;
          member_role: Database["public"]["Enums"]["restaurant_member_role"];
          restaurant_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          member_role?: Database["public"]["Enums"]["restaurant_member_role"];
          restaurant_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          member_role?: Database["public"]["Enums"]["restaurant_member_role"];
          restaurant_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "restaurant_members_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      restaurants: {
        Row: {
          created_at: string;
          delivery_mins: number;
          id: string;
          image_url: string | null;
          is_active: boolean;
          name: string;
          offer_label: string | null;
          price_for_two: number;
          rating: number;
          rating_count: number;
          slug: string;
          tagline: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          delivery_mins?: number;
          id?: string;
          image_url?: string | null;
          is_active?: boolean;
          name: string;
          offer_label?: string | null;
          price_for_two?: number;
          rating?: number;
          rating_count?: number;
          slug: string;
          tagline?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          delivery_mins?: number;
          id?: string;
          image_url?: string | null;
          is_active?: boolean;
          name?: string;
          offer_label?: string | null;
          price_for_two?: number;
          rating?: number;
          rating_count?: number;
          slug?: string;
          tagline?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          granted_at: string;
          granted_by: string | null;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          granted_at?: string;
          granted_by?: string | null;
          role?: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          granted_at?: string;
          granted_by?: string | null;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      can_read_order: { Args: { target_order: string }; Returns: boolean };
      cart_change_item: {
        Args: { p_action: string; p_menu_item_id: string; p_qty?: number };
        Returns: {
          cart_count: number;
          cart_id: string;
          line_qty: number;
          menu_item_id: string;
          restaurant_id: string;
          subtotal: number;
          switched: boolean;
        }[];
      };
      cart_clear: {
        Args: Record<PropertyKey, never>;
        Returns: {
          cleared: boolean;
        }[];
      };
      current_app_role: {
        Args: Record<PropertyKey, never>;
        Returns: Database["public"]["Enums"]["app_role"];
      };
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_restaurant_member: {
        Args: { target_restaurant: string };
        Returns: boolean;
      };
      is_restaurant_owner: {
        Args: { target_restaurant: string };
        Returns: boolean;
      };
      place_order: {
        Args: {
          p_address_city?: string;
          p_address_label?: string;
          p_address_line1?: string;
          p_address_line2?: string;
          p_address_pincode?: string;
          p_coupon_code?: string;
          p_delivery_lat?: number;
          p_delivery_lng?: number;
          p_delivery_notes?: string;
          p_expected_total?: number;
          p_idempotency_key: string;
          p_payment_method?: Database["public"]["Enums"]["payment_method"];
        };
        Returns: {
          order_id: string;
          order_number: string;
          placed_at: string;
          replayed: boolean;
          status: Database["public"]["Enums"]["order_status"];
          total: number;
        }[];
      };
      transition_order_status: {
        Args: {
          p_next: Database["public"]["Enums"]["order_status"];
          p_note?: string;
          p_order_id: string;
        };
        Returns: {
          changed_at: string;
          order_id: string;
          status: Database["public"]["Enums"]["order_status"];
        }[];
      };
    };
    Enums: {
      app_role: "CUSTOMER" | "ADMIN" | "RESTAURANT_OWNER" | "RESTAURANT_STAFF" | "DELIVERY_PARTNER";
      order_status:
        | "PLACED"
        | "CONFIRMED"
        | "PREPARING"
        | "READY_FOR_PICKUP"
        | "PICKED_UP"
        | "OUT_FOR_DELIVERY"
        | "DELIVERED"
        | "CANCELLED";
      payment_method: "CARD" | "UPI" | "COD" | "WALLET";
      payment_status: "PENDING" | "PAID" | "FAILED" | "REFUNDED";
      restaurant_member_role: "OWNER" | "STAFF";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["CUSTOMER", "ADMIN", "RESTAURANT_OWNER", "RESTAURANT_STAFF", "DELIVERY_PARTNER"],
      order_status: [
        "PLACED",
        "CONFIRMED",
        "PREPARING",
        "READY_FOR_PICKUP",
        "PICKED_UP",
        "OUT_FOR_DELIVERY",
        "DELIVERED",
        "CANCELLED",
      ],
      payment_method: ["CARD", "UPI", "COD", "WALLET"],
      payment_status: ["PENDING", "PAID", "FAILED", "REFUNDED"],
      restaurant_member_role: ["OWNER", "STAFF"],
    },
  },
} as const;
