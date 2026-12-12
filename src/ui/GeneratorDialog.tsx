import { useMemo, useState } from 'react';
import { DEFAULT_OPTIONS, DEFAULT_SELECTION, RECIPES, generate } from '../core/generators';
import type { GenOptions, OptionKey } from '../core/generators';
import type { GeneratedFile } from '../core/types';
import { download, zipFiles } from './store';

const ENUMS: Partial<Record<OptionKey, string[]>> = {
  language: ['node', 'python', 'go', 'java', 'dotnet', 'rust', 'static'],
  db: ['none', 'postgres', 'mysql'],
  cloud: ['aws', 'azure', 'gcp'],
  deploy: ['none', 'kubectl', 'helm'],
};
const LABEL: Partial<Record<OptionKey, string>> = {
  appName: 'App name', language: 'Language', port: 'Port', registry: 'Registry', imageTag: 'Image tag', namespace: 'Namespace', domain: 'Domain',
  replicas: 'Replicas', db: 'Database', cache: 'Redis cache', proxy: 'Reverse proxy', ingress: 'Ingress', hpa: 'Autoscaling (HPA)', cloud: 'Cloud',
  region: 'Region', tfVpc: 'Network (VPC/VNet)', tfCluster: 'Kubernetes cluster', tfDatabase: 'Managed database', tfBucket: 'Object storage',
  tfRegistry: 'Container registry', ansibleHardening: 'OS hardening', ansibleDocker: 'Install Docker', deploy: 'Deploy target', sign: 'Sign images (cosign)',
};

interface Props {
  existing: Set<string>;
  onClose(): void;
  onAdd(files: GeneratedFile[]): void;
}

export function GeneratorDialog({ existing, onClose, onAdd }: Props) {
  const [sel, setSel] = useState<Set<string>>(new Set(DEFAULT_SELECTION));
  const [opts, setOpts] = useState<GenOptions>({ ...DEFAULT_OPTIONS });
  const [preview, setPreview] = useState<string | null>(null);

  const files = useMemo(() => generate([...sel], opts), [sel, opts]);
  const keys = useMemo(() => {
    const s = new Set<OptionKey>();
    RECIPES.filter((r) => sel.has(r.id)).forEach((r) => r.options.forEach((k) => s.add(k)));
    return [...s];
  }, [sel]);
  const groups = useMemo(() => {
    const m = new Map<string, typeof RECIPES>();
    for (const r of RECIPES) m.set(r.group, [...(m.get(r.group) ?? []), r]);
    return [...m.entries()];
  }, []);
  const shown = files.find((f) => f.path === preview) ?? files[0];
  const clash = files.filter((f) => existing.has(f.path)).length;

  const toggle = (id: string) =>
    setSel((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const set = <K extends OptionKey>(k: K, v: GenOptions[K]) => setOpts((o) => ({ ...o, [k]: v }));

  const field = (k: OptionKey) => {
    const v = opts[k];
    const label = LABEL[k] ?? k;
    if (ENUMS[k])
      return (
        <label key={k} className="field">
          <span>{label}</span>
          <select value={String(v)} onChange={(e) => set(k, e.target.value as never)}>
            {ENUMS[k]!.map((o) => <option key={o}>{o}</option>)}
          </select>
        </label>
      );
    if (typeof v === 'boolean')
      return (
        <label key={k} className="field check">
          <input type="checkbox" checked={v} onChange={(e) => set(k, e.target.checked as never)} />
          <span>{label}</span>
        </label>
      );
    return (
      <label key={k} className="field">
        <span>{label}</span>
        <input
          type={typeof v === 'number' ? 'number' : 'text'}
          value={String(v)}
          onChange={(e) => set(k, (typeof v === 'number' ? Math.max(0, Number(e.target.value) || 0) : e.target.value) as never)}
        />
      </label>
    );
  };

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Generate project files">
        <div className="modal-head">
          <h2>Generate DevOps / DevSecOps / cloud files</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">
          <div className="col recipes">
            {groups.map(([g, rs]) => (
              <div key={g}>
                <h4>{g}</h4>
                {rs.map((r) => (
                  <label key={r.id} className="recipe">
                    <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />
                    <span><b>{r.title}</b><small>{r.description}</small></span>
                  </label>
                ))}
              </div>
            ))}
          </div>
          <div className="col options">
            <h4>Options</h4>
            <div className="fields">{keys.length ? keys.map(field) : <span className="muted">Select at least one recipe.</span>}</div>
            <h4>Files ({files.length})</h4>
            <div className="gen-files">
              {files.map((f) => (
                <div key={f.path} className={`gen-file ${f === shown ? 'active' : ''}`} onClick={() => setPreview(f.path)}>
                  {f.path}{existing.has(f.path) && <em> · exists</em>}
                </div>
              ))}
            </div>
          </div>
          <div className="col preview">
            <h4>{shown?.path ?? 'Preview'}</h4>
            <pre>{shown?.content ?? ''}</pre>
          </div>
        </div>
        <div className="modal-foot">
          {clash > 0 && <span className="warn-text">{clash} existing file(s) will be overwritten.</span>}
          <span className="spacer" />
          <button className="btn" disabled={!files.length} onClick={() => download(`${opts.appName || 'project'}-infra.zip`, zipFiles(files), 'application/zip')}>Download ZIP</button>
          <button className="btn primary" disabled={!files.length} onClick={() => { onAdd(files); onClose(); }}>Add to workspace</button>
        </div>
      </div>
    </div>
  );
}
