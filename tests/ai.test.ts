import { describe, expect, it } from 'vitest';
import { explainPrompt, extractFence, fixFilePrompt, hardenPrompt, localBody, localEndpoint } from '../src/core/ai';
import type { Diagnostic } from '../src/core/types';

const d: Diagnostic = { file: 'Dockerfile', line: 1, severity: 'warning', rule: 'DF060', message: 'runs as root' };

describe('prompts', () => {
  it('asks explain not to rewrite the file', () => {
    const prompt = explainPrompt(d, 'FROM alpine\n');
    expect(prompt).toContain('Rule: DF060');
    expect(prompt).toContain('Do not return a rewritten file.');
  });
  it('harden names the file and asks for one block', () => {
    expect(hardenPrompt('Dockerfile', 'FROM alpine\n')).toContain('File: Dockerfile');
    expect(hardenPrompt('Dockerfile', 'FROM alpine\n')).toContain('one fenced code block');
  });
  it('fix file lists diagnostics in panel order', () => {
    const second: Diagnostic = { file: 'Dockerfile', line: 4, severity: 'error', rule: 'DF002', message: 'latest' };
    const prompt = fixFilePrompt('Dockerfile', 'FROM alpine\n', [d, second]);
    expect(prompt.indexOf('DF002')).toBeLessThan(prompt.indexOf('DF060'));
  });
  it('truncates harden at 12001 characters', () => {
    expect(hardenPrompt('a', 'x'.repeat(12001))).toContain('1 character omitted');
  });
});

describe('extractFence', () => {
  it('reads the first block and ignores a second', () => {
    expect(extractFence('note\n```typescript\nFROM alpine\n```\n```\nother\n```')).toBe('FROM alpine');
  });
  it('returns null without a fence', () => {
    expect(extractFence('no block here')).toBeNull();
  });
});

describe('localEndpoint', () => {
  it('builds a loopback chat URL and rejects a remote host', () => {
    expect(localEndpoint('http://127.0.0.1:11434/v1')).toEqual({
      ok: true,
      endpoint: 'http://127.0.0.1:11434/v1/chat/completions',
    });
    expect(localEndpoint('https://example.com/v1')).toEqual({ ok: false, reason: 'remote' });
    expect(localBody('llama3.2:1b', 'hi')).toEqual({
      model: 'llama3.2:1b',
      temperature: 0.2,
      messages: [{ role: 'user', content: 'hi' }],
    });
  });
});
