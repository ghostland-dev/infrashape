import type { Category, Graph } from './types';

function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}

function shape(category: Category): string {
  if (category === 'storage') return 'cylinder';
  if (category === 'network') return 'hexagon';
  if (category === 'external') return 'oval';
  return 'rectangle';
}

/** Export a graph as D2 source. Icons stay on the canvas; shapes carry the category. */
export function toD2(g: Graph, direction: 'LR' | 'TB' = 'LR'): string {
  const lines = [`direction: ${direction === 'TB' ? 'down' : 'right'}`];
  const ids = new Map(g.nodes.map((n, i) => [n.id, `n${i}`]));
  g.nodes.forEach((n, i) => {
    lines.push(`n${i}: "${esc(n.label)}\\n${esc(n.kind)}" {`, `  shape: ${shape(n.category)}`, '}');
  });
  for (const e of g.edges) {
    const a = ids.get(e.source);
    const b = ids.get(e.target);
    if (!a || !b) continue;
    const label = e.label ? `: "${esc(e.label)}"` : '';
    if (e.dashed) lines.push(`${a} -> ${b}${label} {`, '  style.stroke-dash: 3', '}');
    else lines.push(`${a} -> ${b}${label}`);
  }
  return lines.join('\n');
}
