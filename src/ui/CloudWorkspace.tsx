import { useEffect, useRef, useState } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { cloudConfigured, cloudProjectUrl, getCloudClient } from '@/cloud/client';
import { CloudConflict, cloudDesigns, type CloudDesign } from '@/cloud/cloudDesigns';
import { currentDocumentEnvelope, openCloudSnapshot } from '@/store/actions';
import { useDocumentStore } from '@/store/documentStore';
import { Button } from './primitives/Button';

export function CloudWorkspace() {
  if (!cloudConfigured) return null;
  return <ConfiguredCloudWorkspace />;
}

function ConfiguredCloudWorkspace() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [started, setStarted] = useState(false);
  const [client, setClient] = useState<SupabaseClient>();
  const [session, setSession] = useState<Session | null>(null);
  const owner = useRef<string | undefined>(undefined);
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [designs, setDesigns] = useState<CloudDesign[]>([]);
  const link = useDocumentStore((state) => state.cloudLink);
  const currentLink = link && link.owner === session?.user.id && link.project === cloudProjectUrl ? link : undefined;
  const [chosen, setChosen] = useState<CloudDesign>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const listGeneration = useRef(0);

  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, [open]);

  useEffect(() => {
    if (!started) return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    void getCloudClient().then((active) => {
      if (cancelled) return;
      setClient(active);
      const { data } = active.auth.onAuthStateChange((event, next) => {
        if (cancelled) return;
        const nextOwner = next?.user.id;
        if (owner.current !== nextOwner || event === 'SIGNED_OUT') {
          setDesigns([]);
          setChosen(undefined);
        }
        if (event === 'SIGNED_OUT') {
          const localLink = useDocumentStore.getState().cloudLink;
          if (localLink && localLink.owner === owner.current && localLink.project === cloudProjectUrl) {
            useDocumentStore.setState({ cloudLink: undefined });
          }
        }
        owner.current = nextOwner;
        setSession(next);
        setReady(true);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    }).catch(() => {
      if (cancelled) return;
      setMessage('Could not start cloud saves. Your local design is unchanged.');
      setReady(true);
    });
    return () => { cancelled = true; unsubscribe?.(); };
  }, [started]);

  useEffect(() => {
    if (!client || !session?.user.id || !open) return;
    let cancelled = false;
    const generation = ++listGeneration.current;
    void cloudDesigns(client).list().then((rows) => {
      if (!cancelled && generation === listGeneration.current) setDesigns(rows);
    }).catch(() => {
      if (!cancelled && generation === listGeneration.current) {
        setMessage('Could not list cloud designs. Local work is still available.');
      }
    });
    return () => { cancelled = true; };
  }, [client, session?.user.id, open]);

  const perform = async (action: () => Promise<void>, failure: string) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof CloudConflict
        ? 'This cloud copy changed elsewhere. Your local draft is safe. Save a separate copy, or export your draft before opening the newer version.'
        : failure);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  const authenticate = (create: boolean) => {
    if (!client || !email.trim() || !password) return;
    void perform(async () => {
      const credentials = { email: email.trim(), password };
      const { error, data } = create
        ? await client.auth.signUp(credentials)
        : await client.auth.signInWithPassword(credentials);
      if (error) throw error;
      setPassword('');
      setMessage(create && !data.session ? 'Check your email to confirm the account, then sign in.' : 'Signed in.');
    }, create ? 'Could not create that account. Check the email and password and try again.' : 'Could not sign in. Check your credentials and connection and try again.');
  };

  const save = (intent: 'insert' | 'update') => {
    const user = session?.user.id;
    const project = cloudProjectUrl;
    if (!client || !user || !project) return;
    void perform(async () => {
      const { documentEpoch: epoch, cloudLink } = useDocumentStore.getState();
      const version = cloudLink?.owner === user && cloudLink.project === project ? cloudLink : undefined;
      if (intent === 'update' && !version) {
        setMessage('This local draft is no longer linked. Nothing was uploaded.');
        return;
      }
      const snapshot = currentDocumentEnvelope();
      const saved = await cloudDesigns(client).save(snapshot, intent === 'update' ? version : undefined);
      if (owner.current !== user) return;
      listGeneration.current += 1;
      setDesigns((rows) => [saved, ...rows.filter((row) => row.id !== saved.id)]);
      const generation = listGeneration.current;
      void cloudDesigns(client).list().then((rows) => {
        if (owner.current === user && generation === listGeneration.current) setDesigns(rows);
      }).catch(() => {});
      if (useDocumentStore.getState().documentEpoch === epoch) {
        useDocumentStore.setState({ cloudLink: { id: saved.id, revision: saved.revision, title: saved.title, owner: user, project } });
      }
      setMessage(`Saved ${saved.title} to the cloud.`);
    }, 'Could not save to the cloud. Your local draft was not changed.');
  };

  const openChosen = () => {
    const user = session?.user.id;
    const project = cloudProjectUrl;
    if (!client || !user || !project || !chosen) return;
    void perform(async () => {
      const localBefore = useDocumentStore.getState();
      const design = await cloudDesigns(client).open(chosen.id);
      if (owner.current !== user) return;
      if (useDocumentStore.getState() !== localBefore) {
        setMessage('Your local design changed while opening. Nothing was replaced; try again.');
        return;
      }
      if (!openCloudSnapshot(design.snapshot, {
        id: design.id, revision: design.revision, title: design.title, owner: user, project,
      })) throw new Error('Invalid cloud design');
      setChosen(undefined);
      setMessage(`Opened ${design.title} from the cloud.`);
    }, 'Could not open that cloud design. Your local draft was not changed.');
  };

  const dismiss = () => {
    if (pending.current) return;
    setOpen(false);
    setChosen(undefined);
    setPassword('');
    setMessage('');
  };

  const field = 'mt-1 block w-full rounded border border-hairline bg-input px-2 py-1 text-ink';
  return (
    <>
      <Button onClick={() => { setStarted(true); setOpen(true); }}>Cloud</Button>
      {open && (
        <dialog ref={dialog} aria-labelledby="cloud-title" aria-modal="true"
          onCancel={(event) => { event.preventDefault(); dismiss(); }}
          className="fixed inset-0 m-auto w-[min(27rem,calc(100vw-2rem))] space-y-3 rounded-lg border border-hairline bg-panel p-4 text-[13px] text-ink shadow-xl backdrop:bg-black/50">
          <div className="flex items-center justify-between">
            <h2 id="cloud-title" className="font-semibold">Cloud designs</h2>
            <Button onClick={dismiss} disabled={busy}>Close</Button>
          </div>
          <p className="text-ink/65">Cloud saves are optional. Local autosave and file export do not need an account.</p>
          {!ready || !client ? (
            <p>{ready ? 'Cloud access is unavailable.' : 'Connecting…'}</p>
          ) : !session ? (
            <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); authenticate(false); }}>
              <label className="block">Email<input className={field} type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} disabled={busy} /></label>
              <label className="block">Password<input className={field} type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy} /></label>
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="rounded bg-accent px-3 py-1 font-bold text-canvas disabled:opacity-40">Sign in</button>
                <Button disabled={busy || !email.trim() || !password} onClick={() => authenticate(true)}>Create account</Button>
              </div>
            </form>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" disabled={busy} onClick={() => save(currentLink ? 'update' : 'insert')}>
                  {currentLink ? 'Update cloud design' : 'Save a new cloud copy'}
                </Button>
                {currentLink && <Button disabled={busy} onClick={() => save('insert')}>Save a cloud copy</Button>}
                <Button disabled={busy} onClick={() => void perform(async () => {
                  const { error } = await client.auth.signOut({ scope: 'local' });
                  if (error) throw error;
                  setMessage('Signed out. Your local design is unchanged.');
                }, 'Could not sign out. Try again when connected.')}>Sign out</Button>
              </div>
              {currentLink && <p>Linked cloud design: {currentLink.title}</p>}
              <h3 className="font-semibold">Open from Cloud</h3>
              {designs.length === 0 && <p className="text-ink/65">No cloud designs yet.</p>}
              <ul className="max-h-48 space-y-1 overflow-auto">
                {designs.map((design) => (
                  <li key={design.id}><Button disabled={busy} onClick={() => setChosen(design)}>{design.title}</Button></li>
                ))}
              </ul>
              {chosen && (
                <div className="space-y-2 rounded border border-hairline p-2">
                  <p>Open {chosen.title}? This replaces the current local draft. Export it first if you want to keep a copy.</p>
                  <div className="flex gap-2">
                    <Button disabled={busy} onClick={() => setChosen(undefined)}>Cancel</Button>
                    <Button variant="primary" disabled={busy} onClick={openChosen}>Open cloud design</Button>
                  </div>
                </div>
              )}
            </>
          )}
          {message && <p role="status">{message}</p>}
        </dialog>
      )}
    </>
  );
}
