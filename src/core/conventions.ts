import type { Graph, GraphNode } from './types';

export interface Check {
  id: 'ha' | 'probe' | 'pin' | 'limits' | 'dns';
  name: string;
  ok: boolean;
}

export interface Glance {
  replicas: number;
  dns?: string;
  score: number;
  checks: Check[];
  gap?: string;
}

const WORKLOADS = new Set(['Deployment', 'StatefulSet', 'DaemonSet', 'service']);

function read(extra?: string): any {
  if (!extra) return {};
  try { return JSON.parse(extra); } catch { return {}; }
}

function imagesOf(node: GraphNode, obj: any): string[] {
  if (node.meta.image) return [node.meta.image];
  if (node.meta.images) return node.meta.images.split(',').map((s) => s.trim()).filter(Boolean);
  const containers = obj.spec?.template?.spec?.containers ?? obj.spec?.containers ?? [];
  return Array.isArray(containers) ? containers.map((c: any) => String(c?.image ?? '')).filter(Boolean) : [];
}

function pinned(image: string): boolean {
  if (!image || image.endsWith(':latest')) return false;
  return image.includes(':') || image.includes('@');
}

function hasProbe(node: GraphNode, obj: any): boolean {
  if (node.meta.healthcheck === 'yes' || obj.healthcheck) return true;
  const containers = obj.spec?.template?.spec?.containers ?? [];
  return Array.isArray(containers) && containers.some((c: any) => c?.readinessProbe || c?.livenessProbe || c?.startupProbe);
}

function hasLimits(obj: any): boolean {
  const limits = obj.deploy?.resources?.limits;
  if (limits && Object.keys(limits).length) return true;
  const containers = obj.spec?.template?.spec?.containers ?? [];
  return Array.isArray(containers) && containers.some((c: any) => c?.resources?.limits && Object.keys(c.resources.limits).length);
}

function dnsName(node: GraphNode, graph: Graph): string | undefined {
  if (node.meta.hosts) return node.meta.hosts;
  for (const other of graph.nodes) {
    if (!other.meta.hosts) continue;
    const raw = other.extra ?? '';
    if (raw.includes(`"${node.label}"`) || raw.includes(node.label)) return other.meta.hosts;
  }
  return undefined;
}

export function glanceOf(node: GraphNode, graph: Graph, env: string): Glance | null {
  if (!WORKLOADS.has(node.kind)) return null;
  const obj = read(node.extra);
  const replicas = Number(node.meta.replicas || obj.spec?.replicas || obj.deploy?.replicas || 1);
  const needHa = env !== 'dev';
  const imgs = imagesOf(node, obj);
  const checks: Check[] = [
    { id: 'ha', name: needHa ? '2+ replicas' : 'replica', ok: needHa ? replicas >= 2 : replicas >= 1 },
    { id: 'probe', name: 'health check', ok: hasProbe(node, obj) },
    { id: 'pin', name: 'pinned image', ok: imgs.length > 0 && imgs.every(pinned) },
    { id: 'limits', name: 'resource limits', ok: hasLimits(obj) },
    { id: 'dns', name: 'DNS name', ok: Boolean(dnsName(node, graph)) },
  ];
  const missed = checks.filter((c) => !c.ok);
  return {
    replicas,
    dns: dnsName(node, graph),
    score: checks.length - missed.length,
    checks,
    gap: missed[0]?.name,
  };
}
