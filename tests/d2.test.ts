import { describe, expect, it } from 'vitest';
import { toD2 } from '../src/core/d2';
import type { Graph } from '../src/core/types';

function graph(partial: Partial<Graph> = {}): Graph {
  return {
    title: 't',
    nodes: [
      { id: 'a', label: 'web', kind: 'service', category: 'compute', meta: {}, sig: '1' },
      { id: 'b', label: 'data', kind: 'volume', category: 'storage', meta: {}, sig: '2' },
    ],
    edges: [{ id: 'e', source: 'a', target: 'b' }],
    notes: [],
    ...partial,
  };
}

describe('toD2', () => {
  it('writes direction', () => {
    expect(toD2(graph()).startsWith('direction: right')).toBe(true);
    expect(toD2(graph(), 'TB').startsWith('direction: down')).toBe(true);
  });
  it('uses a cylinder for storage and joins label with kind', () => {
    const src = toD2(graph());
    expect(src).toContain('n1: "data\\nvolume"');
    expect(src).toContain('shape: cylinder');
  });
  it('writes a solid edge without a style block', () => {
    expect(toD2(graph())).toContain('n0 -> n1');
    expect(toD2(graph())).not.toContain('stroke-dash');
  });
  it('escapes a dashed edge label', () => {
    const src = toD2(graph({ edges: [{ id: 'e', source: 'a', target: 'b', label: 'a "b"', dashed: true }] }));
    expect(src).toContain('"a \\"b\\""');
    expect(src).toContain('style.stroke-dash: 3');
  });
  it('emits only the direction for an empty graph', () => {
    expect(toD2({ title: '', nodes: [], edges: [], notes: [] })).toBe('direction: right');
  });
});
