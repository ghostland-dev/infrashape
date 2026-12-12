import { BROWSER_MODEL, localBody, localEndpoint } from '../core/ai';

type Engine = {
  interruptGenerate(): Promise<void>;
  chat: {
    completions: {
      create(body: { messages: { role: 'user'; content: string }[]; temperature: number }): Promise<{ choices: { message?: { content?: string | null } }[] }>;
    };
  };
};

let engine: Promise<Engine> | null = null;

export async function completeLocal(baseUrl: string, model: string, prompt: string, signal: AbortSignal): Promise<string> {
  const gate = localEndpoint(baseUrl);
  if (!gate.ok) throw new Error(gate.reason === 'invalid' ? 'INVALID' : 'REMOTE');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  const onParent = () => ctrl.abort();
  signal.addEventListener('abort', onParent);
  try {
    const res = await fetch(gate.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(localBody(model, prompt)),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
    return json.choices?.[0]?.message?.content ?? '';
  } catch (err) {
    if (ctrl.signal.aborted && !signal.aborted) throw new Error('TIMEOUT');
    throw err;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onParent);
  }
}

export async function completeBrowser(prompt: string, onProgress: (pct: number) => void, signal: AbortSignal): Promise<string> {
  if (!('gpu' in navigator) || !navigator.gpu) throw new Error('WEBGPU');
  const { CreateMLCEngine } = await import('@mlc-ai/web-llm');
  if (!engine) {
    engine = CreateMLCEngine(BROWSER_MODEL, {
      initProgressCallback: (report) => onProgress(Math.round((report.progress ?? 0) * 100)),
    }).catch((err: unknown) => {
      engine = null;
      throw err;
    }) as Promise<Engine>;
  }
  const ready = await engine;
  const stop = () => {
    void ready.interruptGenerate();
  };
  signal.addEventListener('abort', stop);
  try {
    const out = await ready.chat.completions.create({ messages: [{ role: 'user', content: prompt }], temperature: 0.2 });
    return out.choices[0]?.message?.content ?? '';
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

export function aiErrorMessage(err: unknown): string {
  const code = err instanceof Error ? err.message : '';
  if (code === 'INVALID') return 'The local model address is not a valid URL.';
  if (code === 'REMOTE') return 'The local model address must stay on this machine.';
  if (code === 'WEBGPU') return 'WebGPU is not available in this browser.';
  if (code === 'TIMEOUT') return 'The local model timed out.';
  if (code.startsWith('HTTP ')) return `The local model returned ${code}.`;
  if (err instanceof DOMException && err.name === 'AbortError') return 'Cancelled.';
  if (code.toLowerCase().includes('abort') || code.toLowerCase().includes('interrupt')) return 'Cancelled.';
  return 'Could not reach the local model.';
}
