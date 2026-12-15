import { useCallback, useEffect, useState } from 'react';

import { privacyPolicy, termsOfUse, type LegalDocument } from '@/data/legal';
import { supabase } from '@/lib/supabase';

export type LegalView = { kind: 'terms' | 'privacy'; title: string; document: LegalDocument };
export type LegalReady = { status: 'ready'; version: string; documents: LegalView[]; source: 'backend' | 'bundled' };
export type LegalState = { status: 'loading' } | { status: 'error' } | LegalReady;

type Row = { kind: 'terms' | 'privacy'; version: string; title: string; updated_label: string; sections: { heading: string; body: string }[] };

// The bundled text is the same as the backend's first version. It is used only to let someone read the documents when the backend
// cannot be reached; it never decides which version a person has accepted.
const BUNDLED_VERSION = '2026-11-24';

export async function loadCurrentLegal(): Promise<LegalReady | null> {
  try {
    const { data, error } = await supabase.rpc('current_legal');
    const rows = (data ?? []) as Row[];
    if (!error && rows.length === 2 && rows.some(r => r.kind === 'terms') && rows.some(r => r.kind === 'privacy')
      && typeof rows[0].version === 'string' && rows[0].version.trim() && rows.every(r => r.version === rows[0].version)) {
      const order: Record<string, number> = { terms: 0, privacy: 1 };
      return {
        status: 'ready',
        version: rows[0].version,
        source: 'backend',
        documents: [...rows]
          .sort((a, b) => order[a.kind] - order[b.kind])
          .map((row) => ({ kind: row.kind, title: row.title, document: { updated: row.updated_label, sections: row.sections } })),
      };
    }
  } catch {
    // fall through to null
  }
  return null;
}

export function bundledLegal(): LegalReady {
  return {
    status: 'ready',
    version: BUNDLED_VERSION,
    source: 'bundled',
    documents: [
      { kind: 'terms', title: 'Terms of use', document: termsOfUse },
      { kind: 'privacy', title: 'Privacy policy', document: privacyPolicy },
    ],
  };
}

// For reading only (the links under the sign-up and sign-in buttons): falls back to the bundled text when offline.
export function useLegalForReading(): LegalState {
  const [state, setState] = useState<LegalState>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    loadCurrentLegal().then((loaded) => {
      if (!cancelled) setState(loaded ?? bundledLegal());
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}

// For accepting: the version must come from the backend. If it cannot be loaded the person can try again; nothing is assumed.
export function useLegalForAccepting(): { state: LegalState; reload: () => void } {
  const [state, setState] = useState<LegalState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    loadCurrentLegal().then((loaded) => {
      if (!cancelled) setState(loaded ?? { status: 'error' });
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);
  const reload = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);
  return { state, reload };
}
