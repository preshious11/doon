import { useCallback, useEffect, useState } from 'react';

import { privacyPolicy, termsOfUse, type LegalDocument } from '@/data/legal';
import { supabase } from '@/lib/supabase';

export type LegalView = { kind: 'terms' | 'privacy'; title: string; document: LegalDocument };
export type LegalReady = { status: 'ready'; version: string; documents: LegalView[]; source: 'backend' | 'bundled' };
export type LegalState = { status: 'loading' } | { status: 'error' } | LegalReady;

type Row = { kind: 'terms' | 'privacy'; version: string; title: string; updated_label: string; sections: { heading: string; body: string }[] };
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
function legalRow(value: unknown): value is Row {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return (row.kind === 'terms' || row.kind === 'privacy') && nonempty(row.version) && nonempty(row.title)
    && nonempty(row.updated_label) && Array.isArray(row.sections) && row.sections.length > 0
    && row.sections.every(section => section && nonempty(section.heading) && nonempty(section.body));
}

// The bundled text is the same as the backend's first version. It is used only to let someone read the documents when the backend
// cannot be reached; it never decides which version a person has accepted.
const BUNDLED_VERSION = '2026-11-24';

export async function loadCurrentLegal(): Promise<LegalReady | null> {
  try {
    const { data, error } = await supabase.rpc('current_legal');
    const rows: unknown = data;
    if (!error && Array.isArray(rows) && rows.length === 2 && rows.every(legalRow)
      && rows[0].kind !== rows[1].kind && rows[0].version === rows[1].version) {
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
