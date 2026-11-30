import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';

const FALLBACK_ERROR = 'Manifesto analysis is temporarily unavailable. Please try again.';

export const analyzeManifesto = async (candidateName: string, manifesto: string): Promise<string> => {
  let data: { analysis: string } | null;
  let error: Error | null;
  try {
    ({ data, error } = await supabase.functions.invoke<{ analysis: string }>('analyze-manifesto', {
      body: { candidateName, manifesto },
    }));
  } catch {
    throw new Error(FALLBACK_ERROR);
  }

  if (error) {
    if (error instanceof FunctionsHttpError) {
      let serverMessage: string | undefined;
      try {
        const body: unknown = await error.context.json();
        if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string' && body.error.length <= 250) {
          serverMessage = body.error;
        }
      } catch {
        // Use the generic message below if the function error body is unreadable.
      }
      throw new Error(serverMessage || FALLBACK_ERROR);
    }
    throw new Error(FALLBACK_ERROR);
  }

  if (!data || typeof data.analysis !== 'string' || !data.analysis.trim()) {
    throw new Error(FALLBACK_ERROR);
  }
  return data.analysis.trim();
};
