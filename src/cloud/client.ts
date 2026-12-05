import type { SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

export const cloudConfigured = Boolean(url && key?.startsWith('sb_publishable_'));
let client: Promise<SupabaseClient> | undefined;

export function getCloudClient(): Promise<SupabaseClient> {
  if (!cloudConfigured || !url || !key) return Promise.reject(new Error('Cloud saves are not configured'));
  return client ??= import('@supabase/supabase-js').then(({ createClient }) => createClient(url, key));
}
