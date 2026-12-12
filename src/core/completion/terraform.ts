import type { SourceFile } from '../types';
import { collectTerraform } from '../parsers/terraform';
import type { Suggestion } from './types';

interface Res { attrs: string[]; blocks?: Record<string, string[]>; doc?: string }

const T = (attrs: string, blocks?: Record<string, string>, doc?: string): Res => ({
  attrs: attrs.split(',').map((s) => s.trim()).filter(Boolean),
  blocks: blocks ? Object.fromEntries(Object.entries(blocks).map(([k, v]) => [k, v.split(',').map((s) => s.trim()).filter(Boolean)])) : undefined,
  doc,
});

export const TF_RESOURCES: Record<string, Res> = {
  aws_vpc: T('cidr_block:IPv4 CIDR of the VPC,enable_dns_support,enable_dns_hostnames,instance_tenancy,tags', undefined, 'Virtual private cloud'),
  aws_subnet: T('vpc_id,cidr_block,availability_zone,map_public_ip_on_launch,tags', undefined, 'Subnet in a VPC'),
  aws_internet_gateway: T('vpc_id,tags', undefined, 'Internet gateway'),
  aws_nat_gateway: T('allocation_id,subnet_id,connectivity_type,tags', undefined, 'NAT gateway'),
  aws_eip: T('domain:Use "vpc",instance,tags', undefined, 'Elastic IP'),
  aws_route_table: T('vpc_id,tags', { route: 'cidr_block,gateway_id,nat_gateway_id,transit_gateway_id,vpc_peering_connection_id' }, 'Route table'),
  aws_route_table_association: T('subnet_id,route_table_id'),
  aws_security_group: T('name,name_prefix,description,vpc_id,revoke_rules_on_delete,tags', { ingress: 'from_port,to_port,protocol,cidr_blocks,ipv6_cidr_blocks,security_groups,self,description', egress: 'from_port,to_port,protocol,cidr_blocks,ipv6_cidr_blocks,security_groups,self,description' }, 'Security group'),
  aws_instance: T('ami,instance_type,subnet_id,vpc_security_group_ids,key_name,iam_instance_profile,user_data,associate_public_ip_address,monitoring,ebs_optimized,tags', { root_block_device: 'volume_size,volume_type,encrypted,kms_key_id,delete_on_termination', metadata_options: 'http_tokens:Set to "required" (IMDSv2),http_endpoint,http_put_response_hop_limit' }, 'EC2 instance'),
  aws_launch_template: T('name_prefix,image_id,instance_type,key_name,vpc_security_group_ids,user_data,tags'),
  aws_autoscaling_group: T('name,min_size,max_size,desired_capacity,vpc_zone_identifier,health_check_type,target_group_arns'),
  aws_s3_bucket: T('bucket,force_destroy,tags', undefined, 'S3 bucket'),
  aws_s3_bucket_public_access_block: T('bucket,block_public_acls,block_public_policy,ignore_public_acls,restrict_public_buckets'),
  aws_s3_bucket_versioning: T('bucket', { versioning_configuration: 'status' }),
  aws_s3_bucket_server_side_encryption_configuration: T('bucket', { rule: 'bucket_key_enabled' }),
  aws_db_instance: T('identifier,engine,engine_version,instance_class,allocated_storage,max_allocated_storage,db_name,username,manage_master_user_password,db_subnet_group_name,vpc_security_group_ids,multi_az,storage_encrypted,kms_key_id,backup_retention_period,skip_final_snapshot,final_snapshot_identifier,deletion_protection,publicly_accessible,performance_insights_enabled,tags', undefined, 'RDS instance'),
  aws_db_subnet_group: T('name,subnet_ids,tags'),
  aws_eks_cluster: T('name,role_arn,version,enabled_cluster_log_types,tags', { vpc_config: 'subnet_ids,security_group_ids,endpoint_private_access,endpoint_public_access,public_access_cidrs', encryption_config: 'resources' }, 'EKS cluster'),
  aws_eks_node_group: T('cluster_name,node_group_name,node_role_arn,subnet_ids,instance_types,capacity_type,ami_type,disk_size', { scaling_config: 'desired_size,max_size,min_size' }),
  aws_iam_role: T('name,assume_role_policy,managed_policy_arns,path,max_session_duration,tags'),
  aws_iam_policy: T('name,policy,description,path,tags'),
  aws_iam_role_policy_attachment: T('role,policy_arn'),
  aws_lb: T('name,internal,load_balancer_type,security_groups,subnets,enable_deletion_protection,drop_invalid_header_fields,tags', undefined, 'Load balancer'),
  aws_lb_target_group: T('name,port,protocol,vpc_id,target_type', { health_check: 'path,matcher,interval,healthy_threshold,unhealthy_threshold,timeout' }),
  aws_lb_listener: T('load_balancer_arn,port,protocol,ssl_policy,certificate_arn', { default_action: 'type,target_group_arn' }),
  aws_ecr_repository: T('name,image_tag_mutability,force_delete', { image_scanning_configuration: 'scan_on_push', encryption_configuration: 'encryption_type,kms_key' }),
  aws_lambda_function: T('function_name,role,handler,runtime,filename,source_code_hash,memory_size,timeout,architectures,layers,tags', { environment: 'variables', vpc_config: 'subnet_ids,security_group_ids' }),
  aws_cloudwatch_log_group: T('name,retention_in_days,kms_key_id,tags'),
  aws_kms_key: T('description,enable_key_rotation,deletion_window_in_days,policy,tags'),
  aws_route53_record: T('zone_id,name,type,ttl,records', { alias: 'name,zone_id,evaluate_target_health' }),
  aws_secretsmanager_secret: T('name,description,kms_key_id,recovery_window_in_days,tags'),
  azurerm_resource_group: T('name,location,tags'),
  azurerm_virtual_network: T('name,address_space,location,resource_group_name,tags'),
  azurerm_subnet: T('name,resource_group_name,virtual_network_name,address_prefixes'),
  azurerm_linux_virtual_machine: T('name,resource_group_name,location,size,admin_username,network_interface_ids,disable_password_authentication', { os_disk: 'caching,storage_account_type', admin_ssh_key: 'username,public_key' }),
  azurerm_kubernetes_cluster: T('name,location,resource_group_name,dns_prefix,kubernetes_version', { default_node_pool: 'name,node_count,vm_size,vnet_subnet_id', identity: 'type' }),
  azurerm_storage_account: T('name,resource_group_name,location,account_tier,account_replication_type,min_tls_version,enable_https_traffic_only'),
  google_compute_network: T('name,auto_create_subnetworks,routing_mode'),
  google_compute_subnetwork: T('name,ip_cidr_range,region,network,private_ip_google_access'),
  google_compute_instance: T('name,machine_type,zone,tags', { boot_disk: 'auto_delete', network_interface: 'network,subnetwork' }),
  google_container_cluster: T('name,location,network,subnetwork,remove_default_node_pool,initial_node_count,deletion_protection'),
  google_storage_bucket: T('name,location,uniform_bucket_level_access,force_destroy,public_access_prevention'),
  kubernetes_namespace: T('', { metadata: 'name,labels,annotations' }),
  helm_release: T('name,repository,chart,version,namespace,create_namespace,values,atomic,timeout,wait'),
  random_password: T('length,special,override_special,min_special'),
  random_id: T('byte_length'),
  tls_private_key: T('algorithm,rsa_bits'),
  null_resource: T('triggers'),
  terraform_data: T('input,triggers_replace'),
};

const META = ['count:Number of instances', 'for_each:One instance per map/set element', 'depends_on:Explicit dependencies', 'provider:Provider alias', 'lifecycle'];
const LIFECYCLE = ['create_before_destroy', 'prevent_destroy', 'ignore_changes', 'replace_triggered_by', 'precondition', 'postcondition'];

export const TF_DATA = ['aws_ami', 'aws_availability_zones', 'aws_caller_identity', 'aws_region', 'aws_vpc', 'aws_subnets', 'aws_subnet', 'aws_iam_policy_document', 'aws_eks_cluster', 'aws_eks_cluster_auth', 'aws_route53_zone', 'aws_secretsmanager_secret_version', 'aws_acm_certificate', 'azurerm_client_config', 'azurerm_resource_group', 'google_client_config', 'google_project', 'terraform_remote_state'];
export const TF_PROVIDERS = ['aws', 'azurerm', 'google', 'kubernetes', 'helm', 'random', 'tls', 'null', 'local', 'cloudflare', 'github', 'docker', 'vault', 'datadog'];

const SECTIONS: Record<string, string[]> = {
  terraform: ['required_version:Terraform CLI constraint', 'required_providers', 'backend', 'cloud'],
  variable: ['type', 'description', 'default', 'sensitive', 'nullable', 'validation'],
  output: ['value', 'description', 'sensitive', 'depends_on'],
  module: ['source', 'version', 'count', 'for_each', 'providers', 'depends_on'],
  provider: ['region', 'alias', 'profile', 'default_tags', 'assume_role', 'features', 'subscription_id', 'project'],
  data: ['provider', 'count', 'for_each', 'depends_on'],
  validation: ['condition', 'error_message'],
  lifecycle: LIFECYCLE,
  default_tags: ['tags'],
  required_providers: [],
};

const ATTR_VALUES: Record<string, string[]> = {
  protocol: ['"tcp"', '"udp"', '"icmp"', '"-1"'],
  ip_protocol: ['"tcp"', '"udp"', '"icmp"', '"-1"'],
  type: ['"ingress"', '"egress"', 'string', 'number', 'bool', 'list(string)', 'map(string)', 'object({})'],
  instance_type: ['"t3.micro"', '"t3.small"', '"t3.medium"', '"m6i.large"'],
  engine: ['"postgres"', '"mysql"', '"mariadb"'],
  load_balancer_type: ['"application"', '"network"'],
  capacity_type: ['"ON_DEMAND"', '"SPOT"'],
  http_tokens: ['"required"', '"optional"'],
  image_tag_mutability: ['"IMMUTABLE"', '"MUTABLE"'],
  sse_algorithm: ['"aws:kms"', '"AES256"'],
  effect: ['"Allow"', '"Deny"'],
  type_: [],
  sensitive: ['true', 'false'],
  enable_key_rotation: ['true', 'false'],
  storage_encrypted: ['true', 'false'],
  multi_az: ['true', 'false'],
  skip_final_snapshot: ['false', 'true'],
  publicly_accessible: ['false', 'true'],
  block_public_acls: ['true'],
  block_public_policy: ['true'],
  ignore_public_acls: ['true'],
  restrict_public_buckets: ['true'],
};

export const TF_FUNCTIONS = ['length', 'lookup', 'merge', 'concat', 'flatten', 'keys', 'values', 'element', 'cidrsubnet', 'cidrhost', 'format', 'join', 'split', 'replace', 'lower', 'upper', 'trimspace', 'toset', 'tolist', 'tomap', 'try', 'can', 'coalesce', 'contains', 'file', 'filebase64', 'templatefile', 'jsonencode', 'jsondecode', 'yamlencode', 'base64encode', 'sha256', 'md5', 'timestamp', 'formatdate', 'zipmap', 'distinct', 'sort', 'slice', 'range', 'min', 'max', 'abs', 'ceil', 'floor', 'regex', 'substr', 'one', 'sum'];

const TOP_LEVEL_SNIPPETS: { label: string; body: string; doc: string }[] = [
  { label: 'terraform { backend + providers }', body: 'terraform {\n  required_version = ">= 1.6"\n\n  required_providers {\n    aws = {\n      source  = "hashicorp/aws"\n      version = "~> 5.0"\n    }\n  }\n\n  backend "s3" {\n    bucket         = "${1:my-tf-state}"\n    key            = "${2:project}/terraform.tfstate"\n    region         = "${3:eu-west-3}"\n    dynamodb_table = "${4:tf-locks}"\n    encrypt        = true\n  }\n}', doc: 'Pinned versions + remote locked encrypted state' },
  { label: 'provider "aws" + default_tags', body: 'provider "aws" {\n  region = var.region\n\n  default_tags {\n    tags = {\n      Project     = "${1:project}"\n      Environment = var.environment\n      ManagedBy   = "terraform"\n    }\n  }\n}', doc: '' },
  { label: 'variable (documented)', body: 'variable "${1:name}" {\n  type        = ${2:string}\n  description = "${3:What this controls}"\n  default     = ${4:null}\n}', doc: '' },
  { label: 'variable (sensitive)', body: 'variable "${1:db_password}" {\n  type        = string\n  description = "${2:Secret value, pass via TF_VAR_ or a secrets manager}"\n  sensitive   = true\n}', doc: '' },
  { label: 'output (documented)', body: 'output "${1:name}" {\n  description = "${2:What it is}"\n  value       = ${3:aws_vpc.main.id}\n}', doc: '' },
  { label: 'module (registry, pinned)', body: 'module "${1:vpc}" {\n  source  = "terraform-aws-modules/vpc/aws"\n  version = "~> 5.0"\n\n  name = "${2:main}"\n  cidr = "10.0.0.0/16"\n}', doc: '' },
  { label: 'resource: private S3 bucket', body: 'resource "aws_s3_bucket" "${1:data}" {\n  bucket = "${2:my-bucket}"\n}\n\nresource "aws_s3_bucket_public_access_block" "${1:data}" {\n  bucket                  = aws_s3_bucket.${1:data}.id\n  block_public_acls       = true\n  block_public_policy     = true\n  ignore_public_acls      = true\n  restrict_public_buckets = true\n}\n\nresource "aws_s3_bucket_versioning" "${1:data}" {\n  bucket = aws_s3_bucket.${1:data}.id\n  versioning_configuration {\n    status = "Enabled"\n  }\n}\n\nresource "aws_s3_bucket_server_side_encryption_configuration" "${1:data}" {\n  bucket = aws_s3_bucket.${1:data}.id\n  rule {\n    apply_server_side_encryption_by_default {\n      sse_algorithm = "aws:kms"\n    }\n  }\n}', doc: 'Private, versioned, encrypted bucket' },
  { label: 'resource: VPC + subnets', body: 'resource "aws_vpc" "${1:main}" {\n  cidr_block           = var.vpc_cidr\n  enable_dns_support   = true\n  enable_dns_hostnames = true\n  tags                 = { Name = "${1:main}" }\n}\n\nresource "aws_subnet" "private" {\n  count             = 2\n  vpc_id            = aws_vpc.${1:main}.id\n  cidr_block        = cidrsubnet(aws_vpc.${1:main}.cidr_block, 8, count.index)\n  availability_zone = data.aws_availability_zones.available.names[count.index]\n}', doc: '' },
  { label: 'resource: security group (restricted)', body: 'resource "aws_security_group" "${1:app}" {\n  name_prefix = "${1:app}-"\n  vpc_id      = ${2:aws_vpc.main.id}\n\n  ingress {\n    description = "HTTPS from the load balancer"\n    from_port   = 443\n    to_port     = 443\n    protocol    = "tcp"\n    security_groups = [${3:aws_security_group.lb.id}]\n  }\n\n  egress {\n    from_port   = 0\n    to_port     = 0\n    protocol    = "-1"\n    cidr_blocks = ["0.0.0.0/0"]\n  }\n\n  lifecycle {\n    create_before_destroy = true\n  }\n}', doc: '' },
  { label: 'data: availability zones', body: 'data "aws_availability_zones" "available" {\n  state = "available"\n}', doc: '' },
  { label: 'locals', body: 'locals {\n  name = "${1:project}-${var.environment}"\n  tags = {\n    Project     = "${1:project}"\n    Environment = var.environment\n  }\n}', doc: '' },
];

function nameOf(s: string) { return s.split(':')[0]; }
function docOf(s: string) { return s.includes(':') ? s.slice(s.indexOf(':') + 1) : undefined; }

/** Stack of enclosing blocks at the cursor offset. */
export function blockStack(text: string, offset: number): { type: string; labels: string[]; attr?: boolean }[] {
  const stack: { type: string; labels: string[]; attr?: boolean }[] = [];
  let i = 0;
  let lineStart = 0;
  while (i < offset) {
    const c = text[i];
    if (c === '\n') { lineStart = i + 1; i++; continue; }
    if (c === '"') { i++; while (i < offset && text[i] !== '"' && text[i] !== '\n') { if (text[i] === '\\') i++; i++; } i++; continue; }
    if (c === '#' || (c === '/' && text[i + 1] === '/')) { while (i < offset && text[i] !== '\n') i++; continue; }
    if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? offset : e + 2; continue; }
    if (c === '{') {
      const head = text.slice(lineStart, i);
      const m = /^\s*([A-Za-z_][\w-]*)((?:\s+"[^"]*"|\s+[A-Za-z_][\w-]*)*)\s*(=)?\s*$/.exec(head);
      const labels = m ? [...m[2].matchAll(/"([^"]*)"|([A-Za-z_][\w-]*)/g)].map((x) => x[1] ?? x[2]) : [];
      stack.push({ type: m ? m[1] : '', labels, attr: !!m?.[3] || !m });
    } else if (c === '}') stack.pop();
    i++;
  }
  return stack;
}


/** Names of attributes / nested blocks already written in the block the cursor is in. */
export function existingKeys(text: string, offset: number): Set<string> {
  const out = new Set<string>();
  let depth = 0;
  let start = offset;
  for (let i = offset - 1; i >= 0; i--) {
    const c = text[i];
    if (c === '}') depth++;
    else if (c === '{') {
      if (depth === 0) { start = i + 1; break; }
      depth--;
    }
  }
  let end = text.length;
  depth = 0;
  for (let i = offset; i < text.length; i++) {
    const c = text[i];
    if (c === '{') depth++;
    else if (c === '}') {
      if (depth === 0) { end = i; break; }
      depth--;
    }
  }
  let d = 0;
  for (const line of text.slice(start, end).split('\n')) {
    const clean = line.replace(/"(?:\\.|[^"\\])*"/g, '""');
    if (d === 0) {
      const m = /^\s*([A-Za-z_][\w-]*)\s*(=|\{|"|[A-Za-z_])/.exec(clean);
      if (m) out.add(m[1]);
    }
    d += (clean.match(/[{[(]/g) ?? []).length - (clean.match(/[}\])]/g) ?? []).length;
  }
  return out;
}

export function suggestTerraform(text: string, line: number, column: number, files: SourceFile[], path: string): Suggestion[] {
  const lines = text.split('\n');
  const lineText = lines[line - 1] ?? '';
  const prefix = lineText.slice(0, column - 1);
  let offset = 0;
  for (let i = 0; i < line - 1; i++) offset += lines[i].length + 1;
  offset += column - 1;
  const out: Suggestion[] = [];

  // Labels
  let m = /^\s*resource\s+"([^"]*)$/.exec(prefix);
  if (m) return Object.entries(TF_RESOURCES).map(([k, v]) => ({ label: k, insertText: k, kind: 'module', documentation: v.doc }));
  m = /^\s*data\s+"([^"]*)$/.exec(prefix);
  if (m) return TF_DATA.map((k) => ({ label: k, insertText: k, kind: 'module' }));
  m = /^\s*provider\s+"([^"]*)$/.exec(prefix);
  if (m) return TF_PROVIDERS.map((k) => ({ label: k, insertText: k, kind: 'module' }));

  const model = collectTerraform(files.map((f) => (f.path === path ? { ...f, content: text } : f)));
  const stack = blockStack(text, offset);
  const inStr = ((prefix.match(/"/g) ?? []).length % 2) === 1;
  const interp = /\$\{([^}]*)$/.exec(prefix);
  const exprMatch = interp ? interp[1] : !inStr ? /=\s*(.*)$/.exec(prefix)?.[1] : /\[\s*([^\]]*)$/.exec(prefix)?.[1];
  const inExpr = interp !== null || (/=\s*[^=]*$/.test(prefix) && !inStr) || /\(\s*[^)]*$/.test(prefix) || /\[\s*[^\]]*$/.test(prefix);

  if (inExpr) {
    const expr = exprMatch ?? '';
    const tail = /([A-Za-z_][\w.-]*)$/.exec(expr)?.[1] ?? '';
    const parts = tail.split('.');
    const ids = model.decls;
    const names = (kind: string) => ids.filter((d) => d.kind === kind).map((d) => d.name);
    if (parts.length === 2 && ['var', 'local', 'module'].includes(parts[0])) {
      const kind = parts[0] === 'var' ? 'variable' : parts[0] === 'local' ? 'local' : 'module';
      return names(kind).map((n) => ({ label: n, insertText: n, kind: 'reference', priority: 9, wordOnly: true }));
    }
    if (parts.length === 2 && parts[0] === 'data') return [...new Set(ids.filter((d) => d.kind === 'data').map((d) => d.type!))].map((t) => ({ label: t, insertText: t, kind: 'reference', wordOnly: true }));
    if (parts.length === 3 && parts[0] === 'data') return ids.filter((d) => d.kind === 'data' && d.type === parts[1]).map((d) => ({ label: d.name, insertText: d.name, kind: 'reference', wordOnly: true }));
    if (parts.length === 2 && parts[0] !== 'var') {
      const same = ids.filter((d) => d.kind === 'resource' && d.type === parts[0]);
      if (same.length) return same.map((d) => ({ label: d.name, insertText: d.name, kind: 'reference', priority: 9, wordOnly: true }));
    }
    if (parts.length === 3) {
      const r = TF_RESOURCES[parts[0]];
      const common = ['id', 'arn', 'name', 'tags_all', 'public_ip', 'private_ip', 'endpoint', 'cidr_block', 'dns_name', 'bucket', 'address'];
      return common.map((a) => ({ label: a, insertText: a, kind: 'property', wordOnly: true, documentation: r ? `Attribute of ${parts[0]}` : undefined }));
    }
    // generic references
    out.push({ label: 'var.', insertText: 'var.', kind: 'reference', priority: 8 }, { label: 'local.', insertText: 'local.', kind: 'reference', priority: 8 }, { label: 'module.', insertText: 'module.', kind: 'reference', priority: 7 }, { label: 'data.', insertText: 'data.', kind: 'reference', priority: 6 });
    for (const d of ids.filter((x) => x.kind === 'resource')) out.push({ label: `${d.type}.${d.name}`, insertText: `${d.type}.${d.name}`, kind: 'reference', priority: 7, detail: 'resource' });
    for (const d of ids.filter((x) => x.kind === 'variable')) out.push({ label: `var.${d.name}`, insertText: `var.${d.name}`, kind: 'reference', priority: 9 });
    for (const d of ids.filter((x) => x.kind === 'local')) out.push({ label: `local.${d.name}`, insertText: `local.${d.name}`, kind: 'reference', priority: 8 });
    const attr = /^\s*([A-Za-z_][\w-]*)\s*=/.exec(prefix)?.[1];
    for (const v of ATTR_VALUES[attr ?? ''] ?? []) out.push({ label: v, insertText: v, kind: 'value', priority: 10 });
    for (const f of TF_FUNCTIONS) out.push({ label: f, insertText: `${f}($0)`, snippet: true, kind: 'function', priority: 2 });
    out.push({ label: 'true', insertText: 'true', kind: 'value' }, { label: 'false', insertText: 'false', kind: 'value' }, { label: 'null', insertText: 'null', kind: 'value' });
    return out;
  }
  if (inStr) return out;

  // Top-level
  if (stack.length === 0) {
    for (const k of ['resource', 'data', 'variable', 'output', 'locals', 'module', 'provider', 'terraform', 'moved', 'import', 'check'])
      out.push({ label: k, insertText: k === 'locals' || k === 'terraform' ? `${k} {\n  $0\n}` : k === 'resource' || k === 'data' ? `${k} "$1" "$2" {\n  $0\n}` : `${k} "$1" {\n  $0\n}`, snippet: true, kind: 'keyword', priority: 5 });
    for (const s of TOP_LEVEL_SNIPPETS) out.push({ label: s.label, insertText: s.body, snippet: true, kind: 'snippet', documentation: s.doc, priority: 1 });
    return out;
  }

  // Inside a block: attribute / nested block names
  const top = stack[0];
  const here = stack[stack.length - 1];
  const existing = existingKeys(text, offset);
  const addAttr = (s: string, kindHint: 'property' | 'keyword' = 'property') => {
    const n = nameOf(s);
    if (existing.has(n)) return;
    out.push({ label: n, insertText: `${n} = $0`, snippet: true, kind: kindHint, documentation: docOf(s) });
  };
  const addBlock = (n: string) => out.push({ label: n, insertText: `${n} {\n  $0\n}`, snippet: true, kind: 'keyword', documentation: 'Nested block' });

  if (top.type === 'resource' && top.labels[0]) {
    const res = TF_RESOURCES[top.labels[0]];
    if (stack.length === 1) {
      for (const a of res?.attrs ?? []) addAttr(a);
      for (const a of META) addAttr(a);
      for (const b of Object.keys(res?.blocks ?? {})) addBlock(b);
      addBlock('lifecycle');
      addBlock('provisioner "local-exec"');
      addBlock('dynamic "name"');
      return out;
    }
    if (here.type === 'lifecycle') { for (const a of LIFECYCLE) addAttr(a); return out; }
    const nested = res?.blocks?.[here.type];
    if (nested) { for (const a of nested) addAttr(a); return out; }
    if (here.attr && here.type === 'tags') return out;
    return out;
  }
  if (top.type === 'terraform') {
    if (stack.length === 1) { for (const a of SECTIONS.terraform) (a.startsWith('required_version') ? addAttr(a) : addBlock(nameOf(a))); return out; }
    if (here.type === 'required_providers') {
      for (const p of TF_PROVIDERS.slice(0, 8)) out.push({ label: p, insertText: `${p} = {\n  source  = "hashicorp/${p}"\n  version = "~> \${1:1.0}"\n}`, snippet: true, kind: 'snippet' });
      return out;
    }
    if (here.type === 'backend') for (const a of ['bucket', 'key', 'region', 'dynamodb_table', 'encrypt', 'use_lockfile']) addAttr(a);
    return out;
  }
  const sec = SECTIONS[here.type] ?? SECTIONS[top.type];
  if (sec) {
    for (const a of sec) (['validation', 'default_tags', 'lifecycle', 'assume_role'].includes(nameOf(a)) ? addBlock(nameOf(a)) : addAttr(a));
    if (top.type === 'variable' && stack.length === 1) out.push({ label: 'type', insertText: 'type = ${1|string,number,bool,list(string),map(string),object({})|}', snippet: true, kind: 'property', priority: 6 });
  }
  return out;
}

export function hoverTerraform(text: string, line: number, word: string): string | undefined {
  const l = text.split('\n')[line - 1] ?? '';
  const rm = /^\s*(resource|data)\s+"([^"]+)"/.exec(l);
  if (rm && word === rm[2]) {
    const r = TF_RESOURCES[word];
    return r ? `**${word}**\n\n${r.doc ?? ''}\n\nAttributes: ${r.attrs.slice(0, 12).map((a) => '`' + nameOf(a) + '`').join(', ')}` : undefined;
  }
  for (const r of Object.values(TF_RESOURCES)) for (const a of r.attrs) if (nameOf(a) === word && docOf(a)) return `**${word}** — ${docOf(a)}`;
  return undefined;
}
