import { useMemo, useState } from 'react';
import type { AiSettings } from '../core/ai';
import { repairPrompt, sarifText, sortDiagnostics, toMarkdown, TOOL_VERSION } from '../core/report';
import type { Diagnostic, Severity, SourceFile } from '../core/types';
import { Icon } from './icons';
import { download } from './store';

interface Props {
  diagnostics: Diagnostic[];
  activePath: string;
  files: SourceFile[];
  ai: AiSettings;
  busy: boolean;
  onJump(file: string, line: number): void;
  onNote(message: string): void;
  onTarget(target: AiSettings['target']): void;
  onSettings(): void;
  onTask(task: 'fix' | 'explain', diagnostic: Diagnostic): void;
  onFileTask(task: 'harden' | 'fix-file'): void;
  onStop(): void;
}

const MARK: Record<Severity, string> = { error: '●', warning: '▲', info: 'i' };

export function Problems({ diagnostics, activePath, files, ai, busy, onJump, onNote, onTarget, onSettings, onTask, onFileTask, onStop }: Props) {
  const [scope, setScope] = useState<'file' | 'all'>('all');
  const [sev, setSev] = useState<Set<Severity>>(new Set(['error', 'warning', 'info']));

  const list = useMemo(
    () => sortDiagnostics(diagnostics.filter((d) => sev.has(d.severity) && (scope === 'all' || d.file === activePath))),
    [diagnostics, sev, scope, activePath],
  );
  const groups = useMemo(() => {
    const m = new Map<string, Diagnostic[]>();
    for (const d of list) m.set(d.file, [...(m.get(d.file) ?? []), d]);
    return [...m];
  }, [list]);
  const fileProblems = diagnostics.some((d) => d.file === activePath);
  const count = (s: Severity) => diagnostics.filter((d) => d.severity === s).length;
  const toggle = (s: Severity) =>
    setSev((cur) => {
      const n = new Set(cur);
      if (n.has(s)) n.delete(s);
      else n.add(s);
      return n;
    });
  const filter = { scope, activePath, severities: (['error', 'warning', 'info'] as Severity[]).filter((s) => sev.has(s)) };

  const copyPrompt = async (d: Diagnostic) => {
    const text = repairPrompt(d, files.find((f) => f.path === d.file)?.content);
    try {
      await navigator.clipboard.writeText(text);
      onNote('Repair prompt copied.');
    } catch {
      download('repair-prompt.txt', text, 'text/plain');
      onNote('Repair prompt downloaded.');
    }
  };

  return (
    <div className="problems">
      <div className="problems-head">
        <b>Problems</b>
        {(['error', 'warning', 'info'] as Severity[]).map((s) => (
          <button key={s} className={`chip sev-${s} ${sev.has(s) ? 'on' : ''}`} onClick={() => toggle(s)}>
            {MARK[s]} {count(s)}
          </button>
        ))}
        <button className={`chip ${scope === 'file' ? 'on' : ''}`} onClick={() => setScope('file')}>Current file</button>
        <button className={`chip ${scope === 'all' ? 'on' : ''}`} onClick={() => setScope('all')}>Workspace</button>
        <button className="btn small" onClick={() => download('infrashape-problems.md', toMarkdown(list, filter), 'text/markdown')}>Export Markdown</button>
        <button className="btn small" onClick={() => download('infrashape-problems.sarif.json', sarifText(list, TOOL_VERSION), 'application/sarif+json')}>Export SARIF</button>
        <span className="spacer" />
        <div className="seg">
          <button className={ai.target === 'local' ? 'on' : ''} onClick={() => onTarget('local')}>Local</button>
          <button className={ai.target === 'browser' ? 'on' : ''} onClick={() => onTarget('browser')}>Browser</button>
        </div>
        <button className="btn small" onClick={onSettings}>Model</button>
        <button className="btn small" disabled={!activePath || busy} onClick={() => onFileTask('harden')}>Harden file</button>
        <button className="btn small" disabled={!fileProblems || busy} onClick={() => onFileTask('fix-file')}>Fix file</button>
        {busy && <button className="btn small" onClick={onStop}>Stop</button>}
      </div>
      <div className="problems-list">
        {list.length === 0 && <div className="muted pad">No problems found.</div>}
        {groups.map(([file, items]) => (
          <div key={file}>
            <div className="problem-group">{file} <span>{items.length}</span></div>
            {items.map((d, i) => (
              <div key={`${d.rule}-${d.line}-${i}`} className="problem" onClick={() => onJump(d.file, d.line)}>
                <span className={`sev sev-${d.severity}`}>{MARK[d.severity]}</span>
                <span className="msg">{d.message}</span>
                <span className="rule">{d.rule}</span>
                <span className="loc">{d.line}</span>
                <button className="btn small" disabled={busy} onClick={(e) => { e.stopPropagation(); onTask('fix', d); }}>Fix</button>
                <button className="btn small" disabled={busy} onClick={(e) => { e.stopPropagation(); onTask('explain', d); }}>Explain</button>
                <button className="btn small icon-text" title="Copy prompt" onClick={(e) => { e.stopPropagation(); void copyPrompt(d); }}><Icon name="copy" size={13} /></button>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
