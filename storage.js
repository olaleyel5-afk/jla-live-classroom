import { supabase } from "./supabaseClient.js";

/**
 * Drop-in replacement for the Claude-artifact `window.storage` API, backed by
 * a single generic key/value table in Supabase (see supabase-schema.sql).
 * Every call in the app already goes through these four functions, so the
 * rest of App.jsx needed no changes — only this file is backend-specific.
 */

function escapeLike(str) {
  return str.replace(/[%_]/g, (m) => "\\" + m);
}

export async function safeGet(key, shared = true) {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from("kv_store")
      .select("value")
      .eq("key", key)
      .eq("shared", shared)
      .maybeSingle();
    if (error) return null;
    return data ? data.value : null;
  } catch {
    return null;
  }
}

export async function safeSet(key, value, shared = true) {
  if (!supabase) return false;
  try {
    const { error } = await supabase
      .from("kv_store")
      .upsert({ key, value, shared, updated_at: new Date().toISOString() }, { onConflict: "key" });
    return !error;
  } catch {
    return false;
  }
}

export async function safeSetRetry(key, value, shared = true, attempts = 3) {
  for (let i = 0; i < attempts; i++) {
    const ok = await safeSet(key, value, shared);
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 300 * (i + 1)));
  }
  return false;
}

export async function safeDelete(key, shared = true) {
  if (!supabase) return;
  try {
    await supabase.from("kv_store").delete().eq("key", key).eq("shared", shared);
  } catch {
    /* ignore */
  }
}

export async function safeList(prefix, shared = true) {
  if (!supabase) return [];
  try {
    const { data, error } = await supabase
      .from("kv_store")
      .select("key")
      .eq("shared", shared)
      .like("key", `${escapeLike(prefix)}%`);
    if (error || !data) return [];
    return data.map((row) => row.key);
  } catch {
    return [];
  }
}
