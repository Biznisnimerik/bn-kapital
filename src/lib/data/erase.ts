import { supabase } from '../supabase';
import { allow, type Ctx } from './repo';
import type { Client } from '../domain/types';

/** The client asked to be removed: the server wipes name, phone, notes, the personal page and the conversation.
 *  The money history stays (anonymous) so the books still add up. Online only, owner or manager, cannot be undone. */
export async function eraseClient(c: Ctx, id: string): Promise<Client> {
  allow(c, 'boss');
  const { error } = await supabase.rpc('client_erase', { p_client: id });
  if (error) throw error;
  const { data, error: e2 } = await supabase.from('clients').select('*').eq('id', id).single();
  if (e2) throw e2;
  await c.db.clients.put(data as Client);
  return data as Client;
}
