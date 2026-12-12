import type { SupabaseClient } from '@supabase/supabase-js';

export const cloudProjectUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '');
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

export const cloudConfigured = Boolean(cloudProjectUrl && key?.startsWith('sb_publishable_'));
let client: Promise<SupabaseClient> | undefined;

export function getCloudClient(): Promise<SupabaseClient> {
  if (!cloudConfigured || !cloudProjectUrl || !key) return Promise.reject(new Error('Cloud saves are not configured'));
  return client ??= import('@supabase/supabase-js').then(({ createClient }) => createClient(cloudProjectUrl, key));
}
