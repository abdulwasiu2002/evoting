const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

export function createGeminiAnalyzer(apiKey: string | undefined, fetcher: typeof fetch = fetch) {
  return async (candidateName: string, manifesto: string): Promise<string> => {
    if (!apiKey) throw new Error('Gemini provider unavailable.');

    const prompt = `
      Please analyze the following manifesto for a student election candidate named ${candidateName}.
      Provide a concise summary (max 2 sentences) of their key promises and the tone of their campaign.

      Manifesto:
      "${manifesto}"
    `;

    const response = await fetcher(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 160, temperature: 0.2 },
      }),
    });
    if (!response.ok) throw new Error('Gemini provider request failed.');

    let result: unknown;
    try {
      result = await response.json();
    } catch {
      throw new Error('Gemini provider returned malformed JSON.');
    }

    const candidates = result && typeof result === 'object' ? (result as { candidates?: unknown }).candidates : null;
    const first = Array.isArray(candidates) ? candidates[0] : null;
    const content = first && typeof first === 'object' ? (first as { content?: unknown }).content : null;
    const parts = content && typeof content === 'object' ? (content as { parts?: unknown }).parts : null;
    if (!Array.isArray(parts)) throw new Error('Gemini provider response had no analysis.');

    const text = parts
      .filter((part): part is { text: string } => !!part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string')
      .map((part) => part.text)
      .join('\n')
      .trim();
    if (!text) throw new Error('Gemini provider response had no analysis.');
    return text;
  };
}
