import Editor from '@monaco-editor/react';
import type { OnMount } from '@monaco-editor/react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { monacoLanguage } from '../core/detect';
import type { Diagnostic, FileKind, SourceFile } from '../core/types';
import { monaco, setMarkers } from './monaco';

export interface CodeEditorHandle {
  reveal(line: number): void;
}

interface Props {
  file: SourceFile;
  kind: FileKind;
  diagnostics: Diagnostic[];
  theme: 'dark' | 'light';
  highlight?: { start: number; end: number };
  onChange(content: string): void;
  onCursorLine(line: number): void;
}

export const CodeEditor = forwardRef<CodeEditorHandle, Props>(function CodeEditor({ file, kind, diagnostics, theme, highlight, onChange, onCursorLine }, ref) {
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const cursorCb = useRef(onCursorLine);
  cursorCb.current = onCursorLine;
  const decoRef = useRef<string[]>([]);
  const [mounted, setMounted] = useState(false);

  useImperativeHandle(ref, () => ({
    reveal(line: number) {
      const ed = editorRef.current;
      if (!ed) return;
      ed.revealLineInCenter(line);
      ed.setPosition({ lineNumber: line, column: 1 });
    },
  }));

  const onMount: OnMount = (editor) => {
    editorRef.current = editor;
    editor.onDidChangeCursorPosition((e) => cursorCb.current(e.position.lineNumber));
    setMounted(true);
  };

  useEffect(() => {
    const m = editorRef.current?.getModel();
    if (m) setMarkers(m, diagnostics);
  }, [diagnostics, file.path, mounted]);

  useEffect(() => {
    const ed = editorRef.current;
    if (!ed) return;
    const model = ed.getModel();
    const range = highlight && model ? new monaco.Range(highlight.start, 1, Math.min(highlight.end, model.getLineCount()), 1) : null;
    decoRef.current = ed.deltaDecorations(decoRef.current, range ? [{ range, options: { isWholeLine: true, className: 'node-range', linesDecorationsClassName: 'node-range-gutter' } }] : []);
  }, [highlight?.start, highlight?.end, file.path, mounted]);

  return (
    <Editor
      path={'file:///' + file.path.split('/').map(encodeURIComponent).join('/')}
      language={monacoLanguage(kind, file.path)}
      value={file.content}
      theme={theme === 'dark' ? 'infrashape-dark' : 'infrashape-light'}
      onChange={(v) => onChange(v ?? '')}
      onMount={onMount}
      options={{
        minimap: { enabled: false },
        fontSize: 13,
        tabSize: 2,
        insertSpaces: true,
        automaticLayout: true,
        scrollBeyondLastLine: false,
        renderWhitespace: 'boundary',
        bracketPairColorization: { enabled: true },
        glyphMargin: true,
        padding: { top: 10 },
        quickSuggestions: { other: true, comments: false, strings: true },
        suggestOnTriggerCharacters: true,
        wordBasedSuggestions: 'off',
        snippetSuggestions: 'inline',
        fixedOverflowWidgets: true,
        fontFamily: "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        smoothScrolling: true,
      }}
    />
  );
});
