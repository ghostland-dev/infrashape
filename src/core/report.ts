import type { Diagnostic, Severity } from './types';

export const TOOL_VERSION = '0.1.0';

export interface ReportFilter {
  scope: 'file' | 'all';
  activePath?: string;
  severities: Severity[];
}

const ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
const SARIF_LEVEL: Record<Severity, 'error' | 'warning' | 'note'> = { error: 'error', warning: 'warning', info: 'note' };

export function sortDiagnostics(list: Diagnostic[]): Diagnostic[] {
  return [...list].sort(
    (a, b) => a.file.localeCompare(b.file) || ORDER[a.severity] - ORDER[b.severity] || a.line - b.line || a.rule.localeCompare(b.rule),
  );
}

export function excerpt(content: string, line: number, pad = 8): string {
  const lines = content.split(/\n/);
  const start = Math.max(1, line - pad);
  const end = Math.min(lines.length, line + pad);
  const out: string[] = [];
  for (let n = start; n <= end; n++) out.push(`${n} | ${lines[n - 1] ?? ''}`);
  return out.join('\n');
}

function fence(body: string): string {
  const runs = body.match(/`+/g) ?? [];
  const width = runs.reduce((m, s) => Math.max(m, s.length), 0);
  const tick = '`'.repeat(Math.max(3, width + 1));
  return `${tick}\n${body}\n${tick}`;
}

function omitted(n: number): string {
  const word = n === 1 ? 'character' : 'characters';
  return `File truncated: ${n} ${word} omitted. The excerpt above is the only source context.`;
}

export function repairPrompt(d: Diagnostic, content: string | undefined): string {
  const head = [
    'You are fixing one infrastructure-as-code finding. Change only what is required to resolve it. Keep the rest of the file intact. Return the full corrected file in one fenced code block and do not include other files.',
    '',
    `Rule: ${d.rule}`,
    `Severity: ${d.severity}`,
    `File: ${d.file}`,
    `Line: ${d.line}`,
    `Finding: ${d.message}`,
  ];
  if (content === undefined) return [...head, '', 'File content is not in the workspace.'].join('\n');
  const parts = [...head, '', 'Excerpt:', fence(excerpt(content, d.line))];
  if (content.length <= 12000) parts.push('', 'Full file:', fence(content));
  else parts.push('', omitted(content.length - 12000));
  return parts.join('\n');
}

export function toMarkdown(diagnostics: Diagnostic[], filter: ReportFilter): string {
  const list = sortDiagnostics(diagnostics);
  const scope = filter.scope === 'all' ? 'workspace' : `file ${filter.activePath ?? ''}`.trimEnd();
  const sevs = (['error', 'warning', 'info'] as Severity[]).filter((s) => filter.severities.includes(s));
  const lines = ['# InfraShape problems', '', `Scope: ${scope}`, `Severities: ${sevs.length ? sevs.join(', ') : 'none'}`, ''];
  if (!list.length) {
    lines.push('No problems found.');
    return lines.join('\n');
  }
  let file = '';
  for (const d of list) {
    if (d.file !== file) {
      file = d.file;
      lines.push(`## ${file}`, '');
    }
    lines.push(`- **${d.severity}** \`${d.rule}\` line ${d.line} — ${d.message}`);
  }
  return `${lines.join('\n')}\n`;
}

export function toSarif(diagnostics: Diagnostic[], toolVersion: string) {
  const list = sortDiagnostics(diagnostics);
  const rules = new Map<string, string>();
  for (const d of list) if (!rules.has(d.rule)) rules.set(d.rule, d.message);
  return {
    $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'InfraShape',
            version: toolVersion,
            rules: [...rules].map(([id, text]) => ({ id, shortDescription: { text: id }, fullDescription: { text } })),
          },
        },
        results: list.map((d) => ({
          ruleId: d.rule,
          level: SARIF_LEVEL[d.severity],
          message: { text: d.message },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: d.file.replace(/\\/g, '/') },
                region: {
                  startLine: d.line,
                  ...(d.endLine !== undefined && d.endLine >= d.line ? { endLine: d.endLine } : {}),
                },
              },
            },
          ],
        })),
      },
    ],
  };
}

export function sarifText(diagnostics: Diagnostic[], toolVersion: string): string {
  return `${JSON.stringify(toSarif(diagnostics, toolVersion), null, 2)}\n`;
}
