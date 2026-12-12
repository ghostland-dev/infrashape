import { ReactFlowProvider } from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyze, countBySeverity, diffGraphs, networkView } from '../core/analyze';
import { galaxyOf } from '../core/galaxy';
import { playState } from '../core/play';
import type { GraphDiff } from '../core/analyze';
import { detectKind } from '../core/detect';
import { toMermaid } from '../core/mermaid';
import { toD2 } from '../core/d2';
import { AI_DEFAULTS, explainPrompt, extractFence, fixFilePrompt, hardenPrompt } from '../core/ai';
import type { AiSettings } from '../core/ai';
import { repairPrompt } from '../core/report';
import { Icon } from './icons';
import { aiErrorMessage, completeBrowser, completeLocal } from './modelClient';
import { KIND_LABEL } from '../core/types';
import type { FileKind, GeneratedFile, Graph, GraphNode, SourceFile } from '../core/types';
import { CodeEditor } from './CodeEditor';
import type { CodeEditorHandle } from './CodeEditor';
import { Diagram } from './Diagram';
import { FileTree } from './FileTree';
import { GeneratorDialog } from './GeneratorDialog';
import { Problems } from './Problems';
import { AuthorNotice, Rank } from './Rank';
import { loadSession, saveSession } from './auth';
import type { Session } from './auth';
import { Galaxy } from './Galaxy';
import { Landing } from './Landing';
import { Login } from './Login';
import { addProject, addWorkspace, bucket, fromLegacy, loadLibrary, saveLibrary, select, writeBucket } from './library';
import type { EnvName, Library } from './library';
import { clearWorkspace, download, exampleFiles, loadWorkspace, mergeDemoWorkspace, readDataTransfer, readFileList, zipFiles } from './store';
import { syncWorkspace } from './monaco';

const DEFAULT_HIDDEN = new Set(['variable', 'local']);
const EMPTY_DIFF: GraphDiff = { added: new Set(), changed: new Set(), removed: [], addedEdges: new Set(), removedEdges: [] };

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

function nodeRanges(nodes: GraphNode[], file: string): Map<string, [number, number]> {
  const own = nodes.filter((n) => n.file === file && n.line).sort((a, b) => a.line! - b.line!);
  const m = new Map<string, [number, number]>();
  own.forEach((n, i) => m.set(n.id, [n.line!, n.endLine ?? (own[i + 1] ? own[i + 1].line! - 1 : 1e9)]));
  return m;
}

const DB_FILE = /aws_db_instance|azurerm_(postgresql|mysql|mariadb)|google_sql_database_instance|image:\s*\S*(postgres|mysql|mariadb|mongo)/i;
const SECRET_FILE = /kind:\s*Secret\b|aws_secretsmanager_secret\b|secretKeyRef|POSTGRES_PASSWORD|DB_PASSWORD/i;

function initialLibrary(): Library {
  const existing = loadLibrary();
  if (existing) return existing;
  const saved = loadWorkspace();
  const examples = exampleFiles();
  const merged = saved ? mergeDemoWorkspace(saved, examples) : null;
  return fromLegacy(merged?.files ?? examples, merged?.active ?? 'terraform/main.tf');
}

export function App() {
  const [session, setSession] = useState<Session | null>(() => loadSession());
  const [screen, setScreen] = useState<'land' | 'auth' | 'studio'>(() => (loadSession() ? 'studio' : 'land'));
  const [showGalaxy, setShowGalaxy] = useState(false);
  const [mobilePane, setMobilePane] = useState<'files' | 'editor' | 'diagram' | 'issues'>('diagram');
  const [library, setLibrary] = useState<Library>(initialLibrary);
  const place = bucket(library);
  const files = place.files;
  const active = place.active;
  const setFiles = useCallback((update: SourceFile[] | ((files: SourceFile[]) => SourceFile[])) => {
    setLibrary((lib) => {
      const cur = bucket(lib);
      return writeBucket(lib, { ...cur, files: typeof update === 'function' ? update(cur.files) : update });
    });
  }, []);
  const setActive = useCallback((update: string | ((active: string) => string)) => {
    setLibrary((lib) => {
      const cur = bucket(lib);
      return writeBucket(lib, { ...cur, active: typeof update === 'function' ? update(cur.active) : update });
    });
  }, []);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => ((localStorage.getItem('infrashape:theme') ?? localStorage.getItem('infralens:theme')) as 'dark' | 'light') || 'dark');
  const [dir, setDir] = useState<'LR' | 'TB'>('LR');
  const [view, setView] = useState<'architecture' | 'network'>('architecture');
  const [hidden, setHidden] = useState<Set<string>>(DEFAULT_HIDDEN);
  const [selectedId, setSelectedId] = useState<string>();
  const [showGen, setShowGen] = useState(false);
  const [showProblems, setShowProblems] = useState(true);
  const [split, setSplit] = useState(48);
  const [toast, setToast] = useState('');
  const [dragging, setDragging] = useState(false);
  const [cursorLine, setCursorLine] = useState(1);
  const [ai, setAi] = useState<AiSettings>(() => {
    try {
      const raw = localStorage.getItem('infrashape:ai') ?? localStorage.getItem('infralens:ai');
      if (!raw) return AI_DEFAULTS;
      const parsed = JSON.parse(raw) as Partial<AiSettings>;
      return { ...AI_DEFAULTS, ...parsed, target: parsed.target === 'browser' ? 'browser' : 'local' };
    } catch {
      return AI_DEFAULTS;
    }
  });
  const [showModel, setShowModel] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiProgress, setAiProgress] = useState<number | null>(null);
  const [assist, setAssist] = useState<{ title: string; path: string; current: string; raw: string; proposed: string | null; explain: boolean } | null>(null);
  const editorRef = useRef<CodeEditorHandle>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const dirInput = useRef<HTMLInputElement>(null);
  const pendingLine = useRef<number | null>(null);
  const aiAbort = useRef<AbortController | null>(null);

  const note = useCallback((m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 2600);
  }, []);

  // --- analysis (debounced) -------------------------------------------------
  const dFiles = useDebounced(files, 250);
  const analysis = useMemo(() => analyze(dFiles, active), [dFiles, active]);
  const kinds = useMemo(() => new Map<string, FileKind>(dFiles.map((f) => [f.path, detectKind(f.path, f.content)])), [dFiles]);
  useEffect(() => syncWorkspace(dFiles, kinds), [dFiles, kinds]);

  const activeFile = files.find((f) => f.path === active) ?? files[0];
  const activeKind = kinds.get(activeFile?.path ?? '') ?? 'unknown';

  const graph: Graph = useMemo(() => (view === 'network' ? networkView(analysis.graph) : analysis.graph), [analysis.graph, view]);

  // --- live diff: baseline per file + flash since previous parse -------------
  const baseline = useRef<{ key: string; graph: Graph | null }>({ key: '', graph: null });
  const previous = useRef<Graph | null>(null);
  const [flashKey, setFlashKey] = useState(0);
  const { diff, flash } = useMemo(() => {
    const key = active + '|' + view;
    if (baseline.current.key !== key) {
      baseline.current = { key, graph };
      previous.current = graph;
      return { diff: EMPTY_DIFF, flash: new Set<string>() };
    }
    const sinceBase = diffGraphs(baseline.current.graph, graph);
    const step = diffGraphs(previous.current, graph);
    previous.current = graph;
    return { diff: sinceBase, flash: new Set([...step.added, ...step.changed]) };
  }, [graph, active, view]);
  useEffect(() => {
    if (flash.size) setFlashKey((k) => k + 1);
  }, [flash]);
  const acceptChanges = () => {
    baseline.current = { key: active + '|' + view, graph };
    setFlashKey((k) => k + 1);
    setFiles((f) => [...f]);
  };
  const changeCount = diff.added.size + diff.changed.size + diff.removed.length;

  // --- filters ----------------------------------------------------------------
  const kindCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of graph.nodes) m.set(n.kind, (m.get(n.kind) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [graph]);
  const visibleGraph: Graph = useMemo(() => {
    if (!hidden.size) return graph;
    const nodes = graph.nodes.filter((n) => !hidden.has(n.kind));
    const ids = new Set(nodes.map((n) => n.id));
    return { ...graph, nodes, edges: graph.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) };
  }, [graph, hidden]);
  const visibleDiff: GraphDiff = useMemo(() => ({ ...diff, removed: diff.removed.filter((n) => !hidden.has(n.kind)) }), [diff, hidden]);

  // --- per-node issues + cursor mapping --------------------------------------
  const ranges = useMemo(() => nodeRanges(analysis.graph.nodes, active), [analysis.graph, active]);
  const issues = useMemo(() => {
    const m = new Map<string, { error: number; warning: number; info: number }>();
    for (const d of analysis.diagnostics) {
      if (d.file !== active) continue;
      for (const [id, [a, b]] of ranges)
        if (d.line >= a && d.line <= b) {
          const c = m.get(id) ?? { error: 0, warning: 0, info: 0 };
          c[d.severity]++;
          m.set(id, c);
        }
    }
    return m;
  }, [analysis.diagnostics, ranges, active]);
  const fileIssues = useMemo(() => {
    const m = new Map<string, { error: number; warning: number }>();
    for (const d of analysis.diagnostics) {
      const c = m.get(d.file) ?? { error: 0, warning: 0 };
      if (d.severity === 'error') c.error++;
      else if (d.severity === 'warning') c.warning++;
      m.set(d.file, c);
    }
    return m;
  }, [analysis.diagnostics]);
  const totals = useMemo(() => countBySeverity(analysis.diagnostics), [analysis.diagnostics]);
  const play = useMemo(() => playState({ diagnostics: analysis.diagnostics, files, env: library.env }), [analysis.diagnostics, files, library.env]);
  const galaxy = useMemo(() => galaxyOf(files, analysis.diagnostics), [files, analysis.diagnostics]);

  useEffect(() => {
    let best: string | undefined;
    let size = Infinity;
    for (const [id, [a, b]] of ranges) if (cursorLine >= a && cursorLine <= b && b - a < size) ((best = id), (size = b - a));
    setSelectedId(best);
  }, [cursorLine, ranges]);
  const selected = analysis.graph.nodes.find((n) => n.id === selectedId);
  const highlight = selected && ranges.get(selected.id) ? { start: ranges.get(selected.id)![0], end: Math.min(ranges.get(selected.id)![1], selected.endLine ?? ranges.get(selected.id)![1]) } : undefined;

  // --- persistence ----------------------------------------------------------
  useEffect(() => {
    const t = setTimeout(() => saveLibrary(library), 400);
    return () => clearTimeout(t);
  }, [library]);
  useEffect(() => {
    localStorage.setItem('infrashape:theme', theme);
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    localStorage.setItem('infrashape:ai', JSON.stringify(ai));
  }, [ai]);

  // --- actions ----------------------------------------------------------------
  const jump = useCallback((file: string, line: number) => {
    pendingLine.current = line;
    setActive(file);
    setMobilePane('editor');
    setTimeout(() => {
      if (pendingLine.current) editorRef.current?.reveal(pendingLine.current);
      pendingLine.current = null;
    }, 280);
  }, []);
  useEffect(() => {
    if (pendingLine.current) {
      const t = setTimeout(() => {
        if (pendingLine.current) editorRef.current?.reveal(pendingLine.current);
        pendingLine.current = null;
      }, 320);
      return () => clearTimeout(t);
    }
  }, [active]);

  const update = (content: string) => setFiles((fs) => fs.map((f) => (f.path === activeFile.path ? { ...f, content } : f)));
  const merge = useCallback((incoming: SourceFile[], focus?: string) => {
    if (!incoming.length) return note('No readable text files found.');
    setFiles((fs) => {
      const m = new Map(fs.map((f) => [f.path, f]));
      for (const f of incoming) m.set(f.path, f);
      return [...m.values()].sort((a, b) => a.path.localeCompare(b.path));
    });
    setActive(focus ?? incoming[0].path);
    note(`${incoming.length} file(s) added.`);
  }, [note]);
  const replaceAll = (incoming: SourceFile[]) => {
    if (!incoming.length) return note('No readable text files found.');
    setFiles(incoming.sort((a, b) => a.path.localeCompare(b.path)));
    const pick = incoming.find((f) => /(^|\/)(main\.tf|docker-compose\.ya?ml|Dockerfile|deployment\.ya?ml|ci\.ya?ml|playbook\.ya?ml)$/i.test(f.path)) ?? incoming[0];
    setActive(pick.path);
    note(`Opened ${incoming.length} file(s).`);
  };
  const addGenerated = (gen: GeneratedFile[]) => merge(gen, gen[0]?.path);
  const remove = (p: string) => {
    setFiles((fs) => {
      const n = fs.filter((f) => f.path !== p);
      if (p === active && n.length) setActive(n[0].path);
      return n;
    });
  };
  const create = (p: string) => {
    if (files.some((f) => f.path === p)) return setActive(p);
    setFiles((fs) => [...fs, { path: p, content: '' }].sort((a, b) => a.path.localeCompare(b.path)));
    setActive(p);
  };

  const openFolder = async () => {
    const w = window as unknown as { showDirectoryPicker?: () => Promise<never> };
    if (w.showDirectoryPicker) {
      try {
        const { readDirectoryHandle } = await import('./store');
        const h = await w.showDirectoryPicker();
        return replaceAll(await readDirectoryHandle(h));
      } catch {
        return;
      }
    }
    dirInput.current?.click();
  };

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    replaceAll(await readDataTransfer(e.dataTransfer));
  };

  const copyText = async (text: string, name: string, copied: string, downloaded: string) => {
    try {
      await navigator.clipboard.writeText(text);
      note(copied);
    } catch {
      download(name, text, 'text/plain');
      note(downloaded);
    }
  };
  const runAi = async (prompt: string, path: string, title: string, explain: boolean) => {
    if (aiBusy) return;
    const current = files.find((f) => f.path === path)?.content ?? '';
    const ctrl = new AbortController();
    aiAbort.current = ctrl;
    setAiBusy(true);
    setAiProgress(ai.target === 'browser' ? 0 : null);
    try {
      const raw = ai.target === 'browser' ? await completeBrowser(prompt, setAiProgress, ctrl.signal) : await completeLocal(ai.baseUrl, ai.model, prompt, ctrl.signal);
      const proposed = explain ? null : extractFence(raw);
      setAssist({ title, path, current, raw, proposed, explain });
    } catch (err) {
      note(aiErrorMessage(err));
    } finally {
      setAiBusy(false);
      setAiProgress(null);
      aiAbort.current = null;
    }
  };

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const rect = bodyRef.current!.getBoundingClientRect();
    const move = (ev: MouseEvent) => setSplit(Math.min(80, Math.max(20, ((ev.clientX - rect.left) / rect.width) * 100)));
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const toggleKind = (k: string) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  if (screen === 'land') return <Landing play={play} galaxy={galaxy} onEnter={() => setScreen(session ? 'studio' : 'auth')} />;
  if (!session || screen === 'auth') return <Login onHome={() => setScreen('land')} onSignIn={(user) => { saveSession(user); setSession(user); setScreen('studio'); }} />;

  return (
    <div className="app" data-pane={mobilePane} onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)} onDrop={onDrop}>
      <header className="topbar">
        <button className="brand brand-btn" type="button" onClick={() => setScreen('land')}><span className="logo" />InfraShape</button>
        <button className="btn" type="button" onClick={() => setShowGalaxy(true)}>Galaxy <span className="btn-label">{galaxy.lit}/{galaxy.total}</span></button>
        <button className="btn icon-text" onClick={() => fileInput.current?.click()}><Icon name="folder-open" size={15} /><span className="btn-label">Open files</span></button>
        <button className="btn icon-text" onClick={openFolder}><Icon name="folder" size={15} /><span className="btn-label">Open folder</span></button>
        <button className="btn primary icon-text" onClick={() => setShowGen(true)}><Icon name="spark" size={15} /><span className="btn-label">Generate</span></button>
        <button className="btn icon-text" onClick={() => { if (confirm('Replace the files in this environment with the demo?')) { clearWorkspace(); setLibrary((lib) => writeBucket(lib, { files: exampleFiles(), active: 'terraform/main.tf' })); } }}><Icon name="play" size={15} /><span className="btn-label">Demo</span></button>
        <button className="btn icon-text" onClick={() => download('infrashape-workspace.zip', zipFiles(files), 'application/zip')}><Icon name="download" size={15} /><span className="btn-label">Download ZIP</span></button>
        <span className="spacer" />
        <div className="seg">
          <button className={view === 'architecture' ? 'on' : ''} onClick={() => setView('architecture')}><Icon name="architecture" size={14} /> <span className="btn-label">Architecture</span></button>
          <button className={view === 'network' ? 'on' : ''} onClick={() => setView('network')}><Icon name="network-view" size={14} /> <span className="btn-label">Network</span></button>
        </div>
        <div className="seg">
          <button className={dir === 'LR' ? 'on' : ''} onClick={() => setDir('LR')} title="Left to right" aria-label="Left to right"><Icon name="arrow-right" size={14} /></button>
          <button className={dir === 'TB' ? 'on' : ''} onClick={() => setDir('TB')} title="Top to bottom" aria-label="Top to bottom"><Icon name="arrow-down" size={14} /></button>
        </div>
        <span className="tag" title={session.role}>{session.email}</span>
        <button className="btn small" onClick={() => { saveSession(null); setSession(null); setScreen('land'); }}>Sign out</button>
        <button className="btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title="Toggle theme" aria-label="Toggle theme">{theme === 'dark' ? <Icon name="sun" size={15} /> : <Icon name="moon" size={15} />}</button>
        <button className={`btn status icon-text ${totals.error ? 'err' : totals.warning ? 'warn' : 'ok'}`} onClick={() => { if (window.matchMedia('(max-width: 900px)').matches) { setShowProblems(true); setMobilePane('issues'); } else setShowProblems((s) => !s); }} aria-label="Problems">
          <Icon name="alert" size={14} /> {totals.error} {totals.warning}
        </button>
        <input ref={fileInput} type="file" multiple hidden onChange={async (e) => { merge(await readFileList([...(e.target.files ?? [])])); e.target.value = ''; }} />
        <input ref={dirInput} type="file" hidden {...({ webkitdirectory: '', directory: '' } as object)} multiple onChange={async (e) => { replaceAll(await readFileList([...(e.target.files ?? [])])); e.target.value = ''; }} />
      </header>
      <div className="contextbar">
        <label>Workspace
          <select aria-label="Workspace" value={library.workspaceId} onChange={(e) => setLibrary((lib) => select(lib, { workspaceId: e.target.value }))}>
            {library.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
        <button className="btn small" onClick={() => { const name = window.prompt('Workspace name')?.trim(); if (name) setLibrary((lib) => addWorkspace(lib, name)); }}>+ Workspace</button>
        <label>Project
          <select aria-label="Project" value={library.projectId} onChange={(e) => setLibrary((lib) => select(lib, { projectId: e.target.value }))}>
            {(library.workspaces.find((w) => w.id === library.workspaceId)?.projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <button className="btn small" onClick={() => { const name = window.prompt('Project name')?.trim(); if (name) setLibrary((lib) => addProject(lib, name)); }}>+ Project</button>
        <div className="seg" aria-label="Environment">
          {(['dev', 'stage', 'prod'] as EnvName[]).map((env) => (
            <button key={env} className={library.env === env ? 'on' : ''} onClick={() => setLibrary((lib) => select(lib, { env }))}>{env}</button>
          ))}
        </div>
        <button className="btn small" disabled={!files.some((f) => DB_FILE.test(f.content))} onClick={() => { const f = files.find((file) => DB_FILE.test(file.content)); if (f) setActive(f.path); }}>Databases {files.filter((f) => DB_FILE.test(f.content)).length}</button>
        <button className="btn small" disabled={!files.some((f) => SECRET_FILE.test(f.content))} onClick={() => { const f = files.find((file) => SECRET_FILE.test(file.content)); if (f) setActive(f.path); }}>Secrets {files.filter((f) => SECRET_FILE.test(f.content)).length}</button>
      </div>
      <Rank play={play} />

      <div className="main">
        <FileTree files={files} kinds={kinds} active={activeFile?.path ?? ''} issues={fileIssues} onOpen={(path) => { setActive(path); setMobilePane('editor'); }} onDelete={remove} onCreate={create} />
        <div className="work">
          <div className="panes" ref={bodyRef}>
            <section className="pane editor-pane" style={{ width: `${split}%` }}>
              <div className="pane-head">
                <span className="path">{activeFile?.path ?? '—'}</span>
                <span className="tag">{KIND_LABEL[activeKind]}</span>
              </div>
              <div className="editor-host">
                {activeFile ? (
                  <CodeEditor ref={editorRef} file={activeFile} kind={activeKind} theme={theme} diagnostics={analysis.diagnostics.filter((d) => d.file === activeFile.path)} highlight={highlight} onChange={update} onCursorLine={setCursorLine} />
                ) : (
                  <div className="empty-diagram"><h3>No file</h3><p>Create or open a file to start.</p></div>
                )}
              </div>
            </section>
            <div className="splitter" onMouseDown={startDrag} />
            <section className="pane diagram-pane">
              <div className="pane-head">
                <span className="path">{graph.title} · {library.env}</span>
                <span className="tag">{visibleGraph.nodes.length} nodes · {visibleGraph.edges.length} links</span>
                {changeCount > 0 && <button className="chip on" onClick={acceptChanges} title="Use the current state as the new baseline">{changeCount} change(s) · reset</button>}
                <span className="spacer" />
                <button className="btn small" onClick={() => copyText(toMermaid(visibleGraph, dir), 'diagram.mmd', 'Mermaid copied.', 'Mermaid downloaded.')}>Mermaid</button>
                <button className="btn small" aria-label="Download Mermaid" title="Download Mermaid" onClick={() => { download('diagram.mmd', toMermaid(visibleGraph, dir), 'text/plain'); note('Mermaid downloaded.'); }}>↓</button>
                <button className="btn small" onClick={() => copyText(toD2(visibleGraph, dir), 'diagram.d2', 'D2 copied.', 'D2 downloaded.')}>D2</button>
                <button className="btn small" aria-label="Download D2" title="Download D2" onClick={() => { download('diagram.d2', toD2(visibleGraph, dir), 'text/plain'); note('D2 downloaded.'); }}>↓</button>
              </div>
              {kindCounts.length > 1 && (
                <div className="filters">
                  {kindCounts.map(([k, c]) => (
                    <button key={k} className={`chip ${hidden.has(k) ? '' : 'on'}`} onClick={() => toggleKind(k)}>{k} {c}</button>
                  ))}
                </div>
              )}
              <div className="diagram-host">
                <ReactFlowProvider>
                  <Diagram graph={visibleGraph} diff={visibleDiff} flash={flash} flashKey={flashKey} issues={issues} selectedId={selectedId} dir={dir} env={library.env} theme={theme} resetKey={active + view + files.length}
                    onSelect={(id) => { setSelectedId(id); const n = analysis.graph.nodes.find((x) => x.id === id); if (n?.file && n.line) jump(n.file, n.line); }} />
                </ReactFlowProvider>
                {selected && (
                  <div className="inspector">
                    <div className="insp-title"><b>{selected.label}</b><span className="tag">{selected.kind}</span></div>
                    {Object.entries(selected.meta).map(([k, v]) => <div key={k} className="insp-row"><span>{k}</span><b>{v}</b></div>)}
                    {analysis.diagnostics.filter((d) => d.file === active && ranges.get(selected.id) && d.line >= ranges.get(selected.id)![0] && d.line <= ranges.get(selected.id)![1]).map((d, i) => (
                      <div key={i} className={`insp-diag sev-${d.severity}`} onClick={() => jump(d.file, d.line)}>{d.rule}: {d.message}</div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
          {showProblems && (
            <Problems
              diagnostics={analysis.diagnostics}
              activePath={active}
              files={files}
              ai={ai}
              busy={aiBusy}
              onJump={jump}
              onNote={note}
              onTarget={(target) => setAi((s) => ({ ...s, target }))}
              onSettings={() => setShowModel(true)}
              onStop={() => aiAbort.current?.abort()}
              onTask={(task, d) => {
                const content = files.find((f) => f.path === d.file)?.content;
                const prompt = task === 'fix' ? repairPrompt(d, content) : explainPrompt(d, content);
                void runAi(prompt, d.file, task === 'fix' ? 'Fix' : 'Explain', task === 'explain');
              }}
              onFileTask={(task) => {
                const content = files.find((f) => f.path === active)?.content;
                const prompt = task === 'harden' ? hardenPrompt(active, content) : fixFilePrompt(active, content, analysis.diagnostics.filter((d) => d.file === active));
                void runAi(prompt, active, task === 'harden' ? 'Harden file' : 'Fix file', false);
              }}
            />
          )}
        </div>
      </div>

      {showGen && <GeneratorDialog existing={new Set(files.map((f) => f.path))} onClose={() => setShowGen(false)} onAdd={addGenerated} />}
      {showModel && (
        <div className="modal-back" onClick={() => setShowModel(false)}>
          <form
            className="modal model-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              setAi((s) => ({ ...s, baseUrl: String(data.get('baseUrl') || s.baseUrl), model: String(data.get('model') || s.model) }));
              setShowModel(false);
            }}
          >
            <div className="modal-head"><h2>Local model</h2><button type="button" className="icon-btn" onClick={() => setShowModel(false)} aria-label="Close"><Icon name="close" /></button></div>
            <div className="col">
              <label className="field">Address<input name="baseUrl" type="text" defaultValue={ai.baseUrl} /></label>
              <label className="field">Model<input name="model" type="text" defaultValue={ai.model} /></label>
              <p className="muted">Browser model: Llama-3.2-1B-Instruct-q4f16_1-MLC. The address must stay on this machine.</p>
            </div>
            <div className="modal-foot"><button className="btn primary" type="submit">Save</button></div>
          </form>
        </div>
      )}
      {assist && (
        <div className="modal-back">
          <div className="modal assist-modal">
            <div className="modal-head"><h2>{assist.title}</h2><button className="icon-btn" onClick={() => setAssist(null)} aria-label="Close"><Icon name="close" /></button></div>
            {assist.explain ? (
              <div className="assist-raw">{assist.raw || 'The model returned an empty answer.'}</div>
            ) : (
              <div className="assist-cols">
                <pre><b>Current</b>{'\n'}{assist.current}</pre>
                <pre><b>Proposed</b>{'\n'}{assist.proposed ?? assist.raw}</pre>
              </div>
            )}
            <div className="modal-foot">
              {assist.explain ? (
                <button className="btn" onClick={() => copyText(assist.raw, 'explanation.txt', 'Explanation copied.', 'Explanation downloaded.')}>Copy</button>
              ) : (
                <button
                  className="btn primary"
                  disabled={assist.proposed == null || assist.proposed === assist.current}
                  onClick={() => {
                    if (assist.proposed == null) return;
                    setFiles((fs) => fs.map((f) => (f.path === assist.path ? { ...f, content: assist.proposed! } : f)));
                    setAssist(null);
                    note('File updated.');
                  }}
                >Apply</button>
              )}
              <button className="btn" onClick={() => setAssist(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
      {aiProgress !== null && <div className="toast">Loading browser model {aiProgress}%</div>}
      {dragging && <div className="drop-overlay">Drop files or a folder to analyse them</div>}
      {showGalaxy && (
        <div className="modal-back" onClick={() => setShowGalaxy(false)}>
          <div className="modal galaxy-modal" role="dialog" aria-label="DevSecOps galaxy" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>DevSecOps galaxy</h2>
              <button className="btn" type="button" onClick={() => setShowGalaxy(false)}>Close</button>
            </div>
            <p className="pad muted">{galaxy.quest}</p>
            <Galaxy galaxy={galaxy} onOpen={(path) => { setActive(path); setMobilePane('editor'); setShowGalaxy(false); }} />
          </div>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
      <nav className="mobile-nav" aria-label="Studio">
        <button type="button" className={mobilePane === 'files' ? 'on' : ''} onClick={() => setMobilePane('files')}><Icon name="folder" size={16} />Files</button>
        <button type="button" className={mobilePane === 'editor' ? 'on' : ''} onClick={() => setMobilePane('editor')}><Icon name="file" size={16} />Code</button>
        <button type="button" className={mobilePane === 'diagram' ? 'on' : ''} onClick={() => setMobilePane('diagram')}><Icon name="architecture" size={16} />Diagram</button>
        <button type="button" className={mobilePane === 'issues' ? 'on' : ''} onClick={() => { setShowProblems(true); setMobilePane('issues'); }}><Icon name="alert" size={16} />Issues</button>
      </nav>
      <AuthorNotice />
    </div>
  );
}
