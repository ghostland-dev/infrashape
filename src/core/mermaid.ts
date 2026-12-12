import type { Graph } from './types';

const esc = (s: string) => s.replace(/"/g, "'").replace(/[<>]/g, '').replace(/\n/g, ' ');

/** Export a graph as a Mermaid flowchart (paste it in a README, a wiki, a PR…). */
export function toMermaid(g: Graph, direction: 'LR' | 'TB' = 'LR'): string {
  const ids = new Map(g.nodes.map((n, i) => [n.id, `n${i}`]));
  const out = [`flowchart ${direction}`];
  for (const n of g.nodes) {
    const label = `${esc(n.label)}<br/><i>${esc(n.kind)}</i>`;
    const shape = n.category === 'storage' ? `[("${label}")]` : n.category === 'external' ? `(["${label}"])` : n.category === 'network' ? `{{"${label}"}}` : `["${label}"]`;
    out.push(`  ${ids.get(n.id)}${shape}`);
  }
  for (const e of g.edges) {
    const a = ids.get(e.source);
    const b = ids.get(e.target);
    if (!a || !b) continue;
    const arrow = e.dashed ? '-.->' : '-->';
    out.push(`  ${a} ${arrow}${e.label ? `|${esc(e.label)}|` : ''} ${b}`);
  }
  return out.join('\n');
}
