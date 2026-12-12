import { excerpt, sortDiagnostics } from './report';
import type { Diagnostic } from './types';

export const BROWSER_MODEL = 'Llama-3.2-1B-Instruct-q4f16_1-MLC';

export interface AiSettings {
  target: 'local' | 'browser';
  baseUrl: string;
  model: string;
}

export const AI_DEFAULTS: AiSettings = {
  target: 'local',
  baseUrl: 'http://localhost:11434/v1',
  model: 'llama3.2:1b',
};

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function localEndpoint(baseUrl: string): { ok: true; endpoint: string } | { ok: false; reason: 'invalid' | 'remote' } {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (!LOOPBACK.has(url.hostname)) return { ok: false, reason: 'remote' };
  return { ok: true, endpoint: `${baseUrl.replace(/\/+$/, '')}/chat/completions` };
}

export function localBody(model: string, prompt: string) {
  return { model, temperature: 0.2, messages: [{ role: 'user' as const, content: prompt }] };
}

function fence(body: string): string {
  const runs = body.match(/`+/g) ?? [];
  const width = runs.reduce((m, s) => Math.max(m, s.length), 0);
  const tick = '`'.repeat(Math.max(3, width + 1));
  return `${tick}\n${body}\n${tick}`;
}

function fileSection(content: string | undefined): string {
  if (content === undefined) return 'File content is not in the workspace.';
  if (content.length <= 12000) return `Full file:\n${fence(content)}`;
  const n = content.length - 12000;
  return `File truncated: ${n} ${n === 1 ? 'character' : 'characters'} omitted.`;
}

export function explainPrompt(d: Diagnostic, content: string | undefined): string {
  const head = [
    'You explain one infrastructure-as-code finding to the engineer who owns the file. Say why it matters and what change would resolve it. Do not return a rewritten file.',
    '',
    `Rule: ${d.rule}`,
    `Severity: ${d.severity}`,
    `File: ${d.file}`,
    `Line: ${d.line}`,
    `Finding: ${d.message}`,
  ];
  if (content === undefined) return [...head, '', 'File content is not in the workspace.'].join('\n');
  return [...head, '', 'Excerpt:', fence(excerpt(content, d.line))].join('\n');
}

export function hardenPrompt(path: string, content: string | undefined): string {
  return [
    'You harden one infrastructure-as-code file. Fix secrets in git, unpinned images, root users, open admin ports, missing healthchecks and resource limits when they apply to this file type. Keep behavior that is already safe. Return the full corrected file in one fenced code block and do not include other files.',
    '',
    `File: ${path}`,
    '',
    fileSection(content),
  ].join('\n');
}

export function fixFilePrompt(path: string, content: string | undefined, diagnostics: Diagnostic[]): string {
  const findings = sortDiagnostics(diagnostics).map((d) => `- line ${d.line} ${d.severity} ${d.rule} ${d.message}`);
  return [
    'You fix every finding listed below in this file. Change only what is required. Return the full corrected file in one fenced code block and do not include other files.',
    '',
    `File: ${path}`,
    '',
    'Findings:',
    ...(findings.length ? findings : ['- none']),
    '',
    fileSection(content),
  ].join('\n');
}

/** First fenced block. The language tag is ignored. */
export function extractFence(text: string): string | null {
  const open = /^(`{3,})[^\n]*$/m.exec(text);
  if (!open || open.index === undefined) return null;
  const ticks = open[1];
  const start = open.index + open[0].length;
  const rest = text.slice(start).replace(/^\n/, '');
  const close = rest.indexOf(`\n${ticks}`);
  if (close < 0) return null;
  return rest.slice(0, close);
}
