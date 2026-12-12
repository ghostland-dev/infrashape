import { describe, expect, it } from 'vitest';
import { repairPrompt, sarifText, toMarkdown, toSarif } from '../src/core/report';
import type { Diagnostic } from '../src/core/types';

const warning: Diagnostic = { file: 'docker-compose.yml', line: 12, severity: 'warning', rule: 'DC011', message: 'pin the image' };
const info: Diagnostic = { file: 'a.yml', line: 2, severity: 'info', rule: 'DC050', message: 'restart' };

describe('repairPrompt', () => {
  it('includes the finding and a numbered excerpt', () => {
    const content = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n');
    const prompt = repairPrompt(warning, content);
    expect(prompt).toContain('Rule: DC011');
    expect(prompt).toContain('Severity: warning');
    expect(prompt).toContain('File: docker-compose.yml');
    expect(prompt).toContain('Line: 12');
    expect(prompt).toContain('Finding: pin the image');
    expect(prompt).toContain('4 | line 4');
    expect(prompt).toContain('12 | line 12');
    expect(prompt).toContain('20 | line 20');
    expect(prompt).toContain('Full file:');
  });
  it('keeps a 12000 character file and truncates one past it', () => {
    expect(repairPrompt(warning, 'x'.repeat(12000))).toContain('Full file:');
    expect(repairPrompt(warning, 'x'.repeat(12001))).toContain('1 character omitted');
    expect(repairPrompt(warning, 'x'.repeat(12001))).not.toContain('Full file:');
  });
  it('says when the file is missing', () => {
    expect(repairPrompt(warning, undefined)).toContain('File content is not in the workspace.');
  });
});

describe('toMarkdown', () => {
  it('groups by file in sorted order', () => {
    const md = toMarkdown([info, warning], { scope: 'all', severities: ['error', 'warning', 'info'] });
    expect(md.indexOf('## a.yml')).toBeLessThan(md.indexOf('## docker-compose.yml'));
    expect(md).toContain('**warning** `DC011` line 12');
    expect(md.startsWith('# InfraShape problems')).toBe(true);
  });
  it('reports an empty filter', () => {
    const md = toMarkdown([], { scope: 'file', activePath: 'a.yml', severities: [] });
    expect(md).toContain('Scope: file a.yml');
    expect(md).toContain('Severities: none');
    expect(md.trim().endsWith('No problems found.')).toBe(true);
    expect(md).not.toContain('##');
  });
});

describe('toSarif', () => {
  it('maps info to note and omits a missing endLine', () => {
    const log = toSarif([info], '0.1.0');
    const result = log.runs[0].results[0];
    expect(log.version).toBe('2.1.0');
    expect(result.level).toBe('note');
    expect(result.locations[0].physicalLocation.region).toEqual({ startLine: 2 });
    expect(log.runs[0].tool.driver.rules).toHaveLength(1);
  });
  it('dedupes rules and serializes an empty run', () => {
    const two = toSarif([warning, { ...warning, line: 3, message: 'other' }], '0.1.0');
    expect(two.runs[0].tool.driver.rules).toHaveLength(1);
    expect(two.runs[0].tool.driver.rules[0].fullDescription.text).toBe('other');
    const empty = JSON.parse(sarifText([], '0.1.0'));
    expect(empty.runs[0].results).toEqual([]);
    expect(empty.runs[0].tool.driver.rules).toEqual([]);
    expect(sarifText([], '0.1.0').endsWith('\n')).toBe(true);
  });
});
