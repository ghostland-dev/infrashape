import type { Category, Diagnostic, Graph, GraphEdge, GraphNode, SourceFile } from '../types';
import type { HclDoc, HclItem } from '../hcl';
import { attrsOf, childItems, parseHcl, unquote } from '../hcl';
import { dedupeEdges, diag, isPlaceholderValue, looksLikeSecretName, mkEdge, mkNode } from '../util';

export type TfKind = 'resource' | 'data' | 'module' | 'variable' | 'local' | 'output';

export interface TfDecl {
  id: string;
  kind: TfKind;
  type?: string;
  name: string;
  file: string;
  line: number;
  endLine: number;
  item: HclItem;
  doc: HclDoc;
}

export interface TfModel {
  decls: TfDecl[];
  byId: Map<string, TfDecl>;
  docs: { file: string; doc: HclDoc }[];
}

const KNOWN_PROVIDER = /^(aws|azurerm|azuread|google|kubernetes|helm|cloudflare|random|null|tls|local|archive|time|http|external|docker|github|vault|digitalocean|oci|alicloud|datadog|scaleway|hcloud|ovh)_/;

export function tfCategory(type: string): Category {
  const t = type.toLowerCase();
  if (/(^|_)(vpc|subnet|subnetwork|route|routes|route_table|gateway|nat|security_group|network_acl|lb|alb|elb|eip|vpn|transit|endpoint|network_interface|route53|dns|virtual_network|firewall|nsg|public_ip|peering|cloudfront|api_gateway|apigateway|network|address|load_balancer|private_link)(_|$)/.test(t)) return 'network';
  if (/(^|_)(iam|kms|secret|secretsmanager|acm|waf|wafv2|key_vault|certificate|role|policy|ssm|cognito|guardduty|shield|sso|key_pair|tls)(_|$)/.test(t) && !/s3_bucket_policy/.test(t)) return 'security';
  if (/(^|_)(s3|ebs|efs|fsx|db|rds|dynamodb|elasticache|storage|bucket|disk|volume|redshift|sql|mongodb|cosmosdb|opensearch|elasticsearch|sns|sqs|kinesis|msk|ecr|container_registry|artifact)(_|$)/.test(t)) return 'storage';
  if (/(^|_)(instance|eks|ecs|lambda|autoscaling|launch|launch_template|kubernetes|virtual_machine|container|vm|function|batch|beanstalk|compute|node_group|cluster|app_service|deployment|pod|helm_release|cloud_run|linux_virtual_machine|windows_virtual_machine)(_|$)/.test(t)) return 'compute';
  return 'other';
}

const SHOWN_ATTRS = ['cidr_block', 'availability_zone', 'instance_type', 'ami', 'engine', 'engine_version', 'instance_class', 'bucket', 'name', 'runtime', 'handler', 'port', 'protocol', 'type', 'region', 'location', 'size', 'sku', 'vpc_id', 'cluster_name', 'kubernetes_version', 'version'];

export function collectTerraform(files: SourceFile[]): TfModel {
  const decls: TfDecl[] = [];
  const docs: { file: string; doc: HclDoc }[] = [];
  for (const f of files) {
    const doc = parseHcl(f.content);
    docs.push({ file: f.path, doc });
    for (const item of doc.items) {
      const base = { file: f.path, line: item.line, endLine: item.endLine, item, doc };
      const [a, b] = item.labels;
      if (item.type === 'resource' && a && b) decls.push({ ...base, id: `${a}.${b}`, kind: 'resource', type: a, name: b });
      else if (item.type === 'data' && a && b) decls.push({ ...base, id: `data.${a}.${b}`, kind: 'data', type: a, name: b });
      else if (item.type === 'module' && a) decls.push({ ...base, id: `module.${a}`, kind: 'module', name: a });
      else if (item.type === 'variable' && a) decls.push({ ...base, id: `var.${a}`, kind: 'variable', name: a });
      else if (item.type === 'output' && a) decls.push({ ...base, id: `output.${a}`, kind: 'output', name: a });
      else if (item.type === 'locals') {
        for (const c of childItems(doc, item)) if (c.type === '__attr') decls.push({ ...base, line: c.line, endLine: c.endLine, item: c, id: `local.${c.labels[0]}`, kind: 'local', name: c.labels[0] });
      }
    }
  }
  return { decls, byId: new Map(decls.map((d) => [d.id, d])), docs };
}

interface RefHit { id: string; offset: number; kind: 'var' | 'local' | 'module' | 'data' | 'resource' }
const REF_RE = /\b(var|local|module)\.([A-Za-z_][\w-]*)|\bdata\.([a-z][a-z0-9]*(?:_[a-z0-9]+)*)\.([A-Za-z_][\w-]*)|\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\.([A-Za-z_][\w-]*)/g;

export function findRefs(text: string, from: number, to: number): RefHit[] {
  const out: RefHit[] = [];
  const slice = text.slice(from, to);
  REF_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = REF_RE.exec(slice))) {
    // ignore "x.y" that is the tail of a longer attribute path (e.g. self.aws_x.y) or a string key
    if (m[1]) out.push({ id: `${m[1]}.${m[2]}`, offset: from + m.index, kind: m[1] as RefHit['kind'] });
    else if (m[3]) out.push({ id: `data.${m[3]}.${m[4]}`, offset: from + m.index, kind: 'data' });
    else out.push({ id: `${m[5]}.${m[6]}`, offset: from + m.index, kind: 'resource' });
  }
  return out;
}

function portRange(attrs: Record<string, string>): [number, number] | null {
  const a = Number(attrs.from_port);
  const b = Number(attrs.to_port);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return [a, b];
}

function lintIngress(f: string, line: number, attrs: Record<string, string>, text: string, out: Diagnostic[]) {
  if (!/0\.0\.0\.0\/0|::\/0/.test(text)) return;
  const r = portRange(attrs);
  const all = attrs.protocol === '-1' || attrs.ip_protocol === '-1' || (r && r[0] === 0 && r[1] === 0 && attrs.protocol === '-1');
  if (all) out.push(diag(f, line, 'error', 'TF040', 'Ingress open to the whole Internet on ALL ports/protocols.'));
  else if (r && ((r[0] <= 22 && r[1] >= 22) || (r[0] <= 3389 && r[1] >= 3389)))
    out.push(diag(f, line, 'error', 'TF040', 'SSH/RDP open to 0.0.0.0/0: restrict to a bastion / VPN CIDR (or use SSM).'));
  else if (r && !(r[0] === r[1] && (r[0] === 80 || r[0] === 443)))
    out.push(diag(f, line, 'warning', 'TF041', `Ports ${r[0]}-${r[1]} open to 0.0.0.0/0: only expose what must be public.`));
}

const TAGGABLE = new Set(['aws_instance', 'aws_vpc', 'aws_subnet', 'aws_s3_bucket', 'aws_db_instance', 'aws_security_group', 'aws_lb', 'aws_eks_cluster', 'aws_ebs_volume', 'aws_kms_key', 'aws_internet_gateway', 'aws_nat_gateway', 'aws_route_table', 'aws_lambda_function', 'aws_ecr_repository', 'aws_dynamodb_table']);
const SECRET_ATTRS = new Set(['password', 'master_password', 'admin_password', 'secret_key', 'access_key', 'token', 'api_key', 'client_secret', 'private_key', 'secret', 'administrator_login_password']);

export function lintTerraform(file: SourceFile, scope: SourceFile[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  const f = file.path;
  const model = collectTerraform(scope);
  const mine = model.docs.find((d) => d.file === f)!;
  for (const e of mine.doc.errors) out.push(diag(f, e.line, 'error', 'TF001', e.message));
  const isVars = f.endsWith('.tfvars');
  const used = new Set<string>();
  for (const d of model.decls) for (const r of findRefs(d.doc.text, d.item.start, d.item.end)) used.add(r.id);
  // also count refs from everything else (terraform / provider / backend blocks)
  for (const { doc } of model.docs) for (const it of doc.items) if (!['resource', 'data', 'module', 'variable', 'output', 'locals'].includes(it.type)) for (const r of findRefs(doc.text, it.start, it.end)) used.add(r.id);

  const hasDefaultTags = model.docs.some(({ doc }) => /default_tags/.test(doc.text));
  const hasPab = model.decls.some((d) => d.type === 'aws_s3_bucket_public_access_block');
  const anyResources = model.decls.some((d) => d.kind === 'resource');

  for (const d of model.decls.filter((x) => x.file === f)) {
    const attrs = d.kind === 'local' ? {} : attrsOf(d.doc, d.item);
    const kids = d.kind === 'local' ? [] : childItems(d.doc, d.item);
    const L = d.line;
    const text = d.doc.text.slice(d.item.start, d.item.end);

    // unresolved references
    for (const r of findRefs(d.doc.text, d.item.start, d.item.end)) {
      if (model.byId.has(r.id)) continue;
      const ln = d.doc.lineOf(r.offset);
      if (r.kind === 'var') out.push(diag(f, ln, 'error', 'TF010', `Undeclared input variable: ${r.id}.`));
      else if (r.kind === 'local') out.push(diag(f, ln, 'error', 'TF010', `Undeclared local value: ${r.id}.`));
      else if (r.kind === 'module') out.push(diag(f, ln, 'error', 'TF010', `Undeclared module: ${r.id}.`));
      else if (KNOWN_PROVIDER.test(r.id.replace(/^data\./, ''))) out.push(diag(f, ln, 'error', 'TF011', `Reference to undeclared ${r.kind === 'data' ? 'data source' : 'resource'}: ${r.id}.`));
    }

    if (d.kind === 'variable') {
      if (!attrs.type) out.push(diag(f, L, 'info', 'TF021', `Variable "${d.name}" has no type.`));
      if (!attrs.description) out.push(diag(f, L, 'info', 'TF022', `Variable "${d.name}" has no description.`));
      if (looksLikeSecretName(d.name)) {
        if (attrs.sensitive !== 'true') out.push(diag(f, L, 'warning', 'TF023', `Variable "${d.name}" looks sensitive: add sensitive = true.`));
        if ('default' in attrs && attrs.default && !isPlaceholderValue(attrs.default)) out.push(diag(f, L, 'error', 'TF024', `Variable "${d.name}" has a default value for a secret.`));
      }
      if (!isVars && !used.has(d.id)) out.push(diag(f, L, 'warning', 'TF020', `Variable "${d.name}" is declared but never used.`));
    }
    if (d.kind === 'local' && !used.has(d.id)) out.push(diag(f, L, 'info', 'TF025', `Local "${d.name}" is never used.`));
    if (d.kind === 'output' && !attrs.description) out.push(diag(f, L, 'info', 'TF091', `Output "${d.name}" has no description.`));

    if (d.kind === 'resource' || d.kind === 'module') {
      for (const c of kids) {
        if (c.type === '__attr' && SECRET_ATTRS.has(c.labels[0]) && c.value && /^"[^"$]*"$/.test(c.value) && !isPlaceholderValue(unquote(c.value)))
          out.push(diag(f, c.line, 'error', 'TF030', `Hard-coded secret in "${c.labels[0]}": use a variable marked sensitive, a secrets manager, or random_password.`));
      }
    }
    if (d.kind === 'resource' && d.type) {
      const t = d.type;
      if (t === 'aws_security_group') {
        for (const c of kids.filter((k) => k.type === 'ingress')) lintIngress(f, c.line, attrsOf(d.doc, c), d.doc.text.slice(c.start, c.end), out);
      }
      if (t === 'aws_security_group_rule' && attrs.type === 'ingress') lintIngress(f, L, attrs, text, out);
      if (t === 'aws_vpc_security_group_ingress_rule') lintIngress(f, L, { ...attrs, from_port: attrs.from_port, to_port: attrs.to_port }, text.replace('cidr_ipv4', 'cidr_blocks'), out);
      if (/^(aws_s3_bucket|aws_s3_bucket_acl)$/.test(t) && /public-read(-write)?"/.test(text)) out.push(diag(f, L, 'error', 'TF050', 'Public S3 ACL: buckets should be private (use a CloudFront OAC or presigned URLs).'));
      if (t === 'aws_s3_bucket' && !hasPab) out.push(diag(f, L, 'info', 'TF051', 'No aws_s3_bucket_public_access_block found for your buckets.'));
      if (attrs.publicly_accessible === 'true') out.push(diag(f, L, 'warning', 'TF060', 'Database is publicly accessible.'));
      if (t === 'aws_db_instance' && attrs.storage_encrypted !== 'true') out.push(diag(f, L, 'warning', 'TF061', 'RDS storage is not encrypted: set storage_encrypted = true.'));
      if (attrs.encrypted === 'false') out.push(diag(f, L, 'warning', 'TF062', 'Volume encryption disabled.'));
      if (t === 'aws_db_instance' && attrs.skip_final_snapshot === 'true') out.push(diag(f, L, 'info', 'TF063', 'skip_final_snapshot = true: no backup on destroy.'));
      if (/aws_(iam_policy|iam_role_policy|iam_user_policy)$/.test(t) && /"?Action"?\s*[:=]\s*(\[\s*)?"\*"/.test(text)) out.push(diag(f, L, 'warning', 'TF100', 'IAM policy grants Action "*": apply least privilege.'));
      if (TAGGABLE.has(t) && !('tags' in attrs) && !/^\s*tags\b/m.test(text) && !hasDefaultTags) out.push(diag(f, L, 'info', 'TF090', `${t}.${d.name} has no tags (cost allocation, ownership).`));
    }
    if (d.kind === 'module') {
      const src = attrs.source ?? '';
      if (/^[\w-]+\/[\w-]+\/[\w-]+$/.test(src) && !attrs.version) out.push(diag(f, L, 'warning', 'TF080', `Registry module "${src}" has no version constraint.`));
      if (/^git::|github\.com/.test(src) && !/ref=/.test(src)) out.push(diag(f, L, 'warning', 'TF080', 'Git module source is not pinned: add ?ref=<tag-or-sha>.'));
    }
  }

  // file-level: terraform {} settings
  const tfBlocks = scope.length ? model.docs.flatMap(({ doc }) => doc.items.filter((i) => i.type === 'terraform').map((i) => ({ doc, i }))) : [];
  if (anyResources && f === scope.find((s) => !s.path.endsWith('.tfvars'))?.path) {
    if (!tfBlocks.some(({ doc, i }) => /required_version/.test(doc.text.slice(i.start, i.end)))) out.push(diag(f, 1, 'info', 'TF070', 'No required_version in a terraform {} block.'));
    for (const { doc, i } of tfBlocks) {
      if (doc !== mine.doc) continue;
      const body = doc.text.slice(i.start, i.end);
      const rp = childItems(doc, i).find((c) => c.type === 'required_providers');
      if (rp) for (const prov of childItems(doc, rp)) {
        const t = doc.text.slice(prov.start, prov.end);
        if (!/version/.test(t)) out.push(diag(f, prov.line, 'warning', 'TF071', `Provider "${prov.labels[0]}" has no version constraint.`));
      }
      void body;
    }
    if (!tfBlocks.some(({ doc, i }) => /backend\s+"/.test(doc.text.slice(i.start, i.end)))) out.push(diag(f, 1, 'info', 'TF072', 'No remote backend configured: use a remote, locked state (S3+DynamoDB, GCS, azurerm, Terraform Cloud).'));
  }
  if (isVars) {
    for (const it of mine.doc.items) if (it.type === '__attr' && looksLikeSecretName(it.labels[0]) && it.value && /^"[^"$]+"$/.test(it.value) && !isPlaceholderValue(unquote(it.value)))
      out.push(diag(f, it.line, 'warning', 'TF030', `Secret "${it.labels[0]}" in a .tfvars file: do not commit it (use TF_VAR_ env or a secrets manager).`));
  }
  return out;
}

export function terraformGraph(scope: SourceFile[]): Graph {
  const model = collectTerraform(scope);
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  for (const d of model.decls) {
    const attrs = d.kind === 'local' ? {} : attrsOf(d.doc, d.item);
    const meta: Record<string, string> = {};
    let category: Category = 'other';
    let kind: string = d.kind;
    let label = d.name;
    if (d.kind === 'resource' || d.kind === 'data') {
      category = tfCategory(d.type!);
      kind = d.kind === 'data' ? `data ${d.type}` : d.type!;
      meta.provider = d.type!.split('_')[0];
      for (const k of SHOWN_ATTRS) if (attrs[k] && attrs[k].length < 60 && !/^\s*$/.test(attrs[k])) meta[k] = attrs[k];
    } else if (d.kind === 'module') {
      category = 'other';
      kind = 'module';
      meta.source = attrs.source ?? '';
      meta.version = attrs.version ?? '';
    } else if (d.kind === 'variable') {
      category = 'config';
      meta.type = attrs.type ?? '';
      meta.default = 'default' in attrs ? attrs.default.slice(0, 40) : 'required';
    } else if (d.kind === 'local') category = 'config';
    else if (d.kind === 'output') {
      category = 'config';
      meta.description = attrs.description ?? '';
    }
    nodes.push(mkNode({ id: d.id, label, kind, category, file: d.file, line: d.line, endLine: d.endLine, meta, extra: d.doc.text.slice(d.item.start, d.item.end).replace(/\s+/g, ' ') }));
  }
  for (const d of model.decls) {
    for (const r of findRefs(d.doc.text, d.item.start, d.item.end)) {
      if (r.id !== d.id && model.byId.has(r.id)) edges.push(mkEdge(r.id, d.id, { kind: r.id.startsWith('var.') || r.id.startsWith('local.') ? 'ref' : 'depends' }));
    }
  }
  const providers = new Set(model.decls.filter((d) => d.kind === 'resource').map((d) => d.type!.split('_')[0]));
  return {
    title: 'Terraform',
    nodes,
    edges: dedupeEdges(edges),
    notes: [`${model.decls.filter((d) => d.kind === 'resource').length} resource(s)`, providers.size ? `providers: ${[...providers].join(', ')}` : 'no provider'],
  };
}
