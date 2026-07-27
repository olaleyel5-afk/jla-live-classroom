import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  // Don't crash the whole app — components surface a clear error instead.
  console.error(
    "Missing Supabase credentials. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY " +
      "(in Lovable: Cloud panel → Secrets, or a local .env file — see .env.example)."
  );
}

export const supabase = url && anonKey ? createClient(url, anonKey) : null;
