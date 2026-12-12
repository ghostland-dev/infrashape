import { strToU8, zipSync } from 'fflate';
import type { GeneratedFile, SourceFile } from '../core/types';

const rawExamples = import.meta.glob(['../../examples/**/*', '../../examples/.github/**/*', '../../examples/.gitlab-ci.yml'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export function exampleFiles(): SourceFile[] {
  return Object.entries(rawExamples)
    .map(([k, content]) => ({ path: k.replace('../../examples/', ''), content }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

const KEY = 'infrashape:workspace:v1';
const LEGACY_KEY = 'infralens:workspace:v1';

export interface Persisted {
  files: SourceFile[];
  active: string;
}

/** A saved copy of the bundled demo picks up example files added since it was stored. A workspace with any other path is left as-is. */
export function mergeDemoWorkspace(saved: Persisted, examples: SourceFile[]): Persisted {
  const known = new Set(examples.map((f) => f.path));
  if (saved.files.some((f) => !known.has(f.path))) return saved;
  const have = new Set(saved.files.map((f) => f.path));
  const missing = examples.filter((f) => !have.has(f.path));
  if (!missing.length) return saved;
  return {
    files: [...saved.files, ...missing],
    active: missing.some((f) => f.path === 'Jenkinsfile') ? 'Jenkinsfile' : missing[0].path,
  };
}

export function loadWorkspace(): Persisted | null {
  try {
    const raw = localStorage.getItem(KEY) ?? localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Persisted;
    return Array.isArray(p.files) && p.files.length ? p : null;
  } catch {
    return null;
  }
}

export function saveWorkspace(p: Persisted) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* quota exceeded: ignore, the workspace is just not persisted */
  }
}

export function clearWorkspace() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function download(name: string, data: Uint8Array | string, mime = 'application/octet-stream') {
  const blob = new Blob([data as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function zipFiles(files: (SourceFile | GeneratedFile)[]): Uint8Array {
  const tree: Record<string, Uint8Array> = {};
  for (const f of files) tree[f.path] = strToU8(f.content);
  return zipSync(tree, { level: 6 });
}

export interface TreeNode {
  name: string;
  path: string;
  children?: TreeNode[];
}

export function buildTree(files: SourceFile[]): TreeNode[] {
  const root: TreeNode = { name: '', path: '', children: [] };
  for (const f of files) {
    const parts = f.path.split('/');
    let cur = root;
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join('/');
      if (i === parts.length - 1) cur.children!.push({ name: part, path });
      else {
        let next = cur.children!.find((c) => c.children && c.name === part);
        if (!next) {
          next = { name: part, path, children: [] };
          cur.children!.push(next);
        }
        cur = next;
      }
    });
  }
  const sort = (n: TreeNode) => {
    n.children?.sort((a, b) => (a.children ? 0 : 1) - (b.children ? 0 : 1) || a.name.localeCompare(b.name));
    n.children?.forEach(sort);
  };
  sort(root);
  return root.children!;
}

// --- reading files from disk ------------------------------------------------

const SKIP_DIR = /(^|\/)(\.git|node_modules|\.terraform|\.venv|__pycache__|dist|build|target|\.idea|\.vscode)(\/|$)/;
const BINARY = /\.(png|jpe?g|gif|webp|ico|svg|pdf|zip|gz|tgz|tar|jar|war|exe|dll|so|bin|woff2?|ttf|eot|mp4|mov|lock|tfstate)$/i;
const MAX_BYTES = 400_000;
const MAX_FILES = 500;

export async function readFileList(list: File[]): Promise<SourceFile[]> {
  const out: SourceFile[] = [];
  const prefix = commonDirPrefix(list.map((f) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name));
  for (const f of list) {
    if (out.length >= MAX_FILES) break;
    const rel = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).slice(prefix.length);
    if (!rel || SKIP_DIR.test(rel) || BINARY.test(rel) || f.size > MAX_BYTES) continue;
    try {
      out.push({ path: rel, content: await f.text() });
    } catch {
      /* unreadable: skip */
    }
  }
  return out;
}

function commonDirPrefix(paths: string[]): string {
  if (!paths.length || !paths.every((p) => p.includes('/'))) return '';
  const first = paths[0].split('/')[0] + '/';
  return paths.every((p) => p.startsWith(first)) ? first : '';
}

type DirHandle = { kind: 'directory'; name: string; values(): AsyncIterable<DirHandle | FileHandle> };
type FileHandle = { kind: 'file'; name: string; getFile(): Promise<File> };

export async function readDirectoryHandle(dir: DirHandle, base = '', out: SourceFile[] = []): Promise<SourceFile[]> {
  for await (const h of dir.values()) {
    if (out.length >= MAX_FILES) break;
    const path = base + h.name;
    if (h.kind === 'directory') {
      if (!SKIP_DIR.test(path + '/')) await readDirectoryHandle(h, path + '/', out);
    } else if (!BINARY.test(path)) {
      const f = await h.getFile();
      if (f.size <= MAX_BYTES) out.push({ path, content: await f.text() });
    }
  }
  return out;
}

export async function readDataTransfer(dt: DataTransfer): Promise<SourceFile[]> {
  const out: SourceFile[] = [];
  const walk = async (entry: FileSystemEntry, base: string): Promise<void> => {
    if (out.length >= MAX_FILES) return;
    const path = base + entry.name;
    if (entry.isFile) {
      if (BINARY.test(path) || SKIP_DIR.test(path)) return;
      const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
      if (file.size <= MAX_BYTES) out.push({ path, content: await file.text() });
    } else if (entry.isDirectory && !SKIP_DIR.test(path + '/')) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e, path + '/');
      }
    }
  };
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[];
  if (entries.length) {
    const single = entries.length === 1 && entries[0].isDirectory;
    for (const e of entries) await walk(e, single ? '' : '');
    if (single) {
      const prefix = entries[0].name + '/';
      return out.map((f) => ({ ...f, path: f.path.startsWith(prefix) ? f.path.slice(prefix.length) : f.path }));
    }
    return out;
  }
  return readFileList([...dt.files]);
}
