import { router } from 'expo-router';
import { useState } from 'react';

import { SettingsRow } from '@/components/settings-list';
import { useRemote } from '@/hooks/use-remote';
import { useCopy } from '@/lib/copy';
import { supabase } from '@/lib/supabase';

async function findEntry(signalId: string): Promise<string | null> {
  const { data, error } = await supabase.from('journal_entries').select('id').eq('signal_id', signalId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { id: string } | null)?.id ?? null;
}

/** "I took this trade" adds the signal to the person's journal. Once added, the same button opens the entry. */
export function JournalButton({ signalId }: { signalId: string }) {
  const t = useCopy();
  const { result } = useRemote(() => findEntry(signalId), [signalId]);
  const [added, setAdded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const entryId = added ?? (result.state === 'ready' ? result.data : null);

  const press = async () => {
    if (busy || result.state === 'loading') return;
    if (entryId) return router.push({ pathname: '/journal/[id]', params: { id: entryId } });
    setBusy(true);
    try {
      const { data, error } = await supabase.from('journal_entries').insert({ signal_id: signalId }).select('id').single();
      if (!error && data) setAdded((data as { id: string }).id);
    } catch {
      // The entry was not saved; the button stays as it was.
    } finally {
      setBusy(false);
    }
  };

  return <SettingsRow label={entryId ? t('journal.action.open') : t('journal.action')} icon={require('@/assets/icons/book-open-02.svg')} onPress={press} />;
}
