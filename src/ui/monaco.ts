import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import 'monaco-editor/esm/vs/editor/editor.all';
import 'monaco-editor/esm/vs/language/json/monaco.contribution';
import 'monaco-editor/esm/vs/basic-languages/yaml/yaml.contribution';
import 'monaco-editor/esm/vs/basic-languages/dockerfile/dockerfile.contribution';
import 'monaco-editor/esm/vs/basic-languages/sql/sql.contribution';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import { loader } from '@monaco-editor/react';
import { complete, hover } from '../core/completion';
import type { Suggestion } from '../core/completion';
import type { Diagnostic, FileKind, SourceFile } from '../core/types';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    return label === 'json' ? new jsonWorker() : new editorWorker();
  },
};
loader.config({ monaco });

// --- HCL (Terraform) syntax highlighting -----------------------------------
monaco.languages.register({ id: 'hcl', extensions: ['.tf', '.tfvars', '.hcl'], aliases: ['HCL', 'Terraform'] });
monaco.languages.register({ id: 'groovy', extensions: ['Jenkinsfile'], aliases: ['Groovy', 'Jenkins'] });
monaco.languages.setMonarchTokensProvider('groovy', {
  tokenizer: {
    root: [
      [/\/\/.*$/, 'comment'],
      [/\/\*/, 'comment', '@comment'],
      [/'[^']*'/, 'string'],
      [/"[^"]*"/, 'string'],
      [/\b(pipeline|agent|stage|stages|steps|post|sh|bat|when|environment|options|tools|node)\b/, 'keyword'],
    ],
    comment: [[/\*\//, 'comment', '@pop'], [/./, 'comment']],
  },
});
monaco.languages.setLanguageConfiguration('hcl', {
  comments: { lineComment: '#', blockComment: ['/*', '*/'] },
  brackets: [['{', '}'], ['[', ']'], ['(', ')']],
  autoClosingPairs: [{ open: '{', close: '}' }, { open: '[', close: ']' }, { open: '(', close: ')' }, { open: '"', close: '"', notIn: ['string'] }],
  surroundingPairs: [{ open: '{', close: '}' }, { open: '[', close: ']' }, { open: '(', close: ')' }, { open: '"', close: '"' }],
  indentationRules: { increaseIndentPattern: /^.*[{[(]\s*$/, decreaseIndentPattern: /^\s*[}\])]/ },
});
monaco.languages.setMonarchTokensProvider('hcl', {
  keywords: ['resource', 'data', 'variable', 'output', 'locals', 'module', 'provider', 'terraform', 'for', 'in', 'if', 'else', 'moved', 'import', 'check'],
  constants: ['true', 'false', 'null'],
  tokenizer: {
    root: [
      [/#.*$/, 'comment'],
      [/\/\/.*$/, 'comment'],
      [/\/\*/, 'comment', '@comment'],
      [/<<-?\s*([A-Za-z_]\w*)/, { token: 'string', next: '@heredoc.$1' }],
      [/\b(var|local|module|data|each|count|self|path|terraform)\b(?=\.)/, 'variable.predefined'],
      [/[a-z][a-z0-9]*(?:_[a-z0-9]+)+(?=\.)/, 'type'],
      [/[A-Za-z_][\w-]*(?=\s*=[^=])/, 'attribute.name'],
      [/[A-Za-z_][\w-]*/, { cases: { '@keywords': 'keyword', '@constants': 'constant', '@default': 'identifier' } }],
      [/\d+(\.\d+)?/, 'number'],
      [/"/, 'string', '@string'],
      [/[{}()[\]]/, '@brackets'],
      [/[=<>!+\-*/%?:&|]+/, 'operator'],
    ],
    comment: [[/[^/*]+/, 'comment'], [/\*\//, 'comment', '@pop'], [/[/*]/, 'comment']],
    string: [[/\$\{/, { token: 'delimiter.bracket', next: '@interp' }], [/[^\\"$]+/, 'string'], [/\\./, 'string.escape'], [/\$/, 'string'], [/"/, 'string', '@pop']],
    interp: [[/\}/, { token: 'delimiter.bracket', next: '@pop' }], [/[^}]+/, 'variable']],
    heredoc: [[/^\s*([A-Za-z_]\w*)\s*$/, { cases: { '$1==$S2': { token: 'string', next: '@pop' }, '@default': 'string' } }], [/.*/, 'string']],
  },
} as monaco.languages.IMonarchLanguage);

monaco.editor.defineTheme('infrashape-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6b7a90', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'c4a1ff' },
    { token: 'type', foreground: '5fd3bc' },
    { token: 'attribute.name', foreground: '8cc7ff' },
    { token: 'variable.predefined', foreground: 'ffb86b' },
    { token: 'string', foreground: 'a6e3a1' },
  ],
  colors: {
    'editor.background': '#0e1420',
    'editorGutter.background': '#0e1420',
    'editor.lineHighlightBackground': '#16202f',
    'editorLineNumber.foreground': '#4a5a73',
    'editorLineNumber.activeForeground': '#9fb3cc',
    'editorSuggestWidget.background': '#141c2b',
    'editorSuggestWidget.border': '#26344b',
  },
});
monaco.editor.defineTheme('infrashape-light', {
  base: 'vs',
  inherit: true,
  rules: [{ token: 'comment', foreground: '7a8799', fontStyle: 'italic' }, { token: 'attribute.name', foreground: '1d63b8' }, { token: 'type', foreground: '0e8a74' }],
  colors: { 'editor.background': '#fbfcfe' },
});

// --- Completion + hover wired to the workspace -----------------------------
export interface ModelInfo {
  kind: FileKind;
  path: string;
}
const registry = { files: [] as SourceFile[], models: new Map<string, ModelInfo>() };

export function syncWorkspace(files: SourceFile[], kinds: Map<string, FileKind>) {
  registry.files = files;
  registry.models.clear();
  for (const f of files) registry.models.set(f.path, { kind: kinds.get(f.path) ?? 'unknown', path: f.path });
}

function pathOf(model: monaco.editor.ITextModel): string {
  const p = model.uri.path.replace(/^\//, '');
  return p;
}

const K = monaco.languages.CompletionItemKind;
const KIND_MAP: Record<Suggestion['kind'], monaco.languages.CompletionItemKind> = {
  keyword: K.Keyword,
  property: K.Property,
  value: K.Value,
  snippet: K.Snippet,
  reference: K.Reference,
  function: K.Function,
  module: K.Module,
};

function tokenStart(lang: string, prefix: string): number {
  const re = lang === 'dockerfile' ? /[^\s=]*$/ : lang === 'hcl' ? /[A-Za-z0-9_.\-]*$/ : lang === 'yaml' ? /[^\s,[\]{}()"']*$/ : /[A-Za-z0-9_.\-@/]*$/;
  const m = re.exec(prefix);
  return m ? prefix.length - m[0].length : prefix.length;
}

for (const lang of ['yaml', 'dockerfile', 'hcl', 'ini', 'plaintext']) {
  monaco.languages.registerCompletionItemProvider(lang, {
    triggerCharacters: ['.', ' ', '-', '"', ':', '=', '/', '$', '{'],
    provideCompletionItems(model, position) {
      const path = pathOf(model);
      const info = registry.models.get(path);
      if (!info || info.kind === 'unknown') return { suggestions: [] };
      const text = model.getValue();
      const items = complete({ kind: info.kind, path, text, line: position.lineNumber, column: position.column, files: registry.files });
      const lineText = model.getLineContent(position.lineNumber);
      const prefix = lineText.slice(0, position.column - 1);
      const word = model.getWordUntilPosition(position);
      const startCol = tokenStart(lang, prefix) + 1;
      const seen = new Set<string>();
      const suggestions: monaco.languages.CompletionItem[] = [];
      for (const s of items) {
        const key = `${s.kind}:${s.label}`;
        if (seen.has(key)) continue;
        seen.add(key);
        suggestions.push({
          label: s.label,
          kind: KIND_MAP[s.kind],
          insertText: s.insertText,
          insertTextRules: s.snippet ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
          detail: s.detail,
          documentation: s.documentation ? { value: s.documentation } : undefined,
          sortText: String(9 - Math.min(9, s.priority ?? 3)) + s.label,
          range: { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: s.wordOnly ? word.startColumn : startCol, endColumn: word.endColumn },
          filterText: s.label,
        });
      }
      return { suggestions };
    },
  });
  monaco.languages.registerHoverProvider(lang, {
    provideHover(model, position) {
      const path = pathOf(model);
      const info = registry.models.get(path);
      if (!info) return null;
      const w = model.getWordAtPosition(position);
      const md = hover({ kind: info.kind, path, text: model.getValue(), line: position.lineNumber, column: position.column, files: registry.files }, w?.word ?? '');
      return md ? { contents: [{ value: md }] } : null;
    },
  });
}

export function setMarkers(model: monaco.editor.ITextModel, diagnostics: Diagnostic[]) {
  const sev = { error: monaco.MarkerSeverity.Error, warning: monaco.MarkerSeverity.Warning, info: monaco.MarkerSeverity.Info };
  const markers: monaco.editor.IMarkerData[] = diagnostics
    .filter((d) => d.line <= model.getLineCount())
    .map((d) => {
      const lineEnd = Math.min(d.endLine ?? d.line, model.getLineCount());
      const first = model.getLineFirstNonWhitespaceColumn(d.line) || 1;
      return {
        severity: sev[d.severity],
        message: d.message,
        code: d.rule,
        source: 'infrashape',
        startLineNumber: d.line,
        startColumn: first,
        endLineNumber: Math.min(lineEnd, d.line + 3),
        endColumn: model.getLineMaxColumn(Math.min(lineEnd, d.line + 3)),
      };
    });
  monaco.editor.setModelMarkers(model, 'infrashape', markers);
}

export { monaco };
