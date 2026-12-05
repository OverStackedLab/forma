import type { SupabaseClient } from '@supabase/supabase-js';

export type CloudDesign = {
  id: string;
  title: string;
  revision: number;
  updated_at: string;
};
export type CloudVersion = Pick<CloudDesign, 'id' | 'revision'>;

const columns = 'id,title,revision,updated_at';

export class CloudConflict extends Error {}

export function cloudDesigns(client: SupabaseClient) {
  return {
    async list(): Promise<CloudDesign[]> {
      const { data, error } = await client.from('cloud_designs')
        .select(columns).order('updated_at', { ascending: false });
      if (error) throw error;
      return data;
    },
    async open(id: string): Promise<CloudDesign & { snapshot: unknown }> {
      const { data, error } = await client.from('cloud_designs')
        .select(`${columns},snapshot`).eq('id', id).single();
      if (error) throw error;
      return data;
    },
    async save(snapshot: { doc: { docTitle: string }; schemaVersion: number }, version?: CloudVersion): Promise<CloudDesign> {
      const title = snapshot.doc.docTitle.trim().slice(0, 200) || 'Untitled Design';
      if (!version) {
        const { data, error } = await client.from('cloud_designs')
          .insert({ title, snapshot }).select(columns).single();
        if (error) throw error;
        return data;
      }
      const { data, error } = await client.rpc('update_cloud_design', {
        design_id: version.id,
        expected_revision: version.revision,
        new_title: title,
        new_snapshot: snapshot,
      }).maybeSingle();
      if (error) throw error;
      if (!data) throw new CloudConflict();
      return data as CloudDesign;
    },
  };
}
