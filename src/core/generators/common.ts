import type { GeneratedFile } from '../types';

export type Language = 'node' | 'python' | 'go' | 'java' | 'dotnet' | 'rust' | 'static';
export type Cloud = 'aws' | 'azure' | 'gcp';

export interface GenOptions {
  appName: string;
  language: Language;
  port: number;
  registry: string;
  imageTag: string;
  namespace: string;
  domain: string;
  replicas: number;
  // compose
  db: 'none' | 'postgres' | 'mysql';
  cache: boolean;
  proxy: boolean;
  // kubernetes / helm
  ingress: boolean;
  hpa: boolean;
  // terraform
  cloud: Cloud;
  region: string;
  tfVpc: boolean;
  tfCluster: boolean;
  tfDatabase: boolean;
  tfBucket: boolean;
  tfRegistry: boolean;
  // ansible
  ansibleHardening: boolean;
  ansibleDocker: boolean;
  // ci/cd
  deploy: 'none' | 'kubectl' | 'helm';
  sign: boolean;
}

export const DEFAULT_OPTIONS: GenOptions = {
  appName: 'myapp',
  language: 'node',
  port: 3000,
  registry: 'ghcr.io/acme',
  imageTag: '1.0.0',
  namespace: 'myapp',
  domain: 'myapp.example.com',
  replicas: 2,
  db: 'postgres',
  cache: true,
  proxy: true,
  ingress: true,
  hpa: true,
  cloud: 'aws',
  region: 'eu-west-3',
  tfVpc: true,
  tfCluster: true,
  tfDatabase: true,
  tfBucket: true,
  tfRegistry: true,
  ansibleHardening: true,
  ansibleDocker: true,
  deploy: 'helm',
  sign: true,
};

export type OptionKey = keyof GenOptions;

export interface Recipe {
  id: string;
  title: string;
  group: 'Containers' | 'Kubernetes' | 'Infrastructure as Code' | 'CI/CD' | 'DevSecOps';
  description: string;
  options: OptionKey[];
  generate(o: GenOptions): GeneratedFile[];
}

export function slug(s: string): string {
  return (s || 'app').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'app';
}
export function snake(s: string): string {
  return slug(s).replace(/-/g, '_');
}
export function file(path: string, content: string): GeneratedFile {
  return { path, content: content.replace(/^\n/, '').replace(/\s+$/, '') + '\n' };
}
export function image(o: GenOptions): string {
  return `${o.registry.replace(/\/$/, '')}/${slug(o.appName)}`;
}
