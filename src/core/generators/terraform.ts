import { file, slug } from './common';
import type { GenOptions, Recipe } from './common';

function aws(o: GenOptions) {
  const n = slug(o.appName);
  const vars: string[] = [];
  const outs: string[] = [];
  const main: string[] = [];
  const v = (name: string, type: string, desc: string, def?: string) =>
    vars.push(`variable "${name}" {\n  type        = ${type}\n  description = "${desc}"${def !== undefined ? `\n  default     = ${def}` : ''}\n}`);

  v('region', 'string', 'AWS region', `"${o.region}"`);
  v('environment', 'string', 'Environment name (dev, staging, prod)', '"dev"');
  main.push(`locals {
  name = "${n}-\${var.environment}"
}

data "aws_availability_zones" "available" {
  state = "available"
}`);

  if (o.tfVpc || o.tfCluster || o.tfDatabase) {
    v('vpc_cidr', 'string', 'CIDR block of the VPC', '"10.0.0.0/16"');
    main.push(`module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "~> 5.0"

  name = local.name
  cidr = var.vpc_cidr

  azs              = slice(data.aws_availability_zones.available.names, 0, 3)
  private_subnets  = [for i in range(3) : cidrsubnet(var.vpc_cidr, 4, i)]
  public_subnets   = [for i in range(3) : cidrsubnet(var.vpc_cidr, 8, i + 48)]
  database_subnets = [for i in range(3) : cidrsubnet(var.vpc_cidr, 8, i + 56)]

  enable_nat_gateway     = true
  single_nat_gateway     = var.environment != "prod"
  enable_dns_hostnames   = true
  enable_flow_log        = true
  create_flow_log_cloudwatch_iam_role  = true
  create_flow_log_cloudwatch_log_group = true

  public_subnet_tags  = { "kubernetes.io/role/elb" = 1 }
  private_subnet_tags = { "kubernetes.io/role/internal-elb" = 1 }
}`);
    outs.push(`output "vpc_id" {\n  description = "ID of the VPC"\n  value       = module.vpc.vpc_id\n}`, `output "private_subnet_ids" {\n  description = "Private subnet IDs"\n  value       = module.vpc.private_subnets\n}`);
  }
  if (o.tfCluster) {
    v('kubernetes_version', 'string', 'EKS Kubernetes version', '"1.31"');
    main.push(`module "eks" {
  source  = "terraform-aws-modules/eks/aws"
  version = "~> 20.0"

  cluster_name    = local.name
  cluster_version = var.kubernetes_version

  vpc_id     = module.vpc.vpc_id
  subnet_ids = module.vpc.private_subnets

  cluster_endpoint_public_access = false
  enable_cluster_creator_admin_permissions = true

  eks_managed_node_groups = {
    default = {
      instance_types = ["t3.large"]
      min_size       = 2
      max_size       = 6
      desired_size   = 2
    }
  }
}`);
    outs.push(`output "cluster_name" {\n  description = "EKS cluster name"\n  value       = module.eks.cluster_name\n}`);
  }
  if (o.tfDatabase) {
    main.push(`resource "aws_security_group" "db" {
  name_prefix = "\${local.name}-db-"
  description = "PostgreSQL access from the application subnets only"
  vpc_id      = module.vpc.vpc_id

  ingress {
    description = "PostgreSQL from private subnets"
    from_port   = 5432
    to_port     = 5432
    protocol    = "tcp"
    cidr_blocks = module.vpc.private_subnets_cidr_blocks
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_db_instance" "main" {
  identifier = local.name

  engine         = "postgres"
  engine_version = "16.4"
  instance_class = "db.t4g.medium"

  allocated_storage     = 20
  max_allocated_storage = 100
  storage_encrypted     = true

  db_name                     = "${snakeApp(n)}"
  username                    = "${snakeApp(n)}"
  manage_master_user_password = true

  db_subnet_group_name   = module.vpc.database_subnet_group_name
  vpc_security_group_ids = [aws_security_group.db.id]
  publicly_accessible    = false
  multi_az               = var.environment == "prod"

  backup_retention_period      = 7
  deletion_protection          = var.environment == "prod"
  skip_final_snapshot          = var.environment != "prod"
  final_snapshot_identifier    = var.environment == "prod" ? "\${local.name}-final" : null
  performance_insights_enabled = true
}`);
    outs.push(`output "db_endpoint" {\n  description = "PostgreSQL endpoint"\n  value       = aws_db_instance.main.endpoint\n}`);
  }
  if (o.tfBucket) {
    main.push(`resource "aws_s3_bucket" "assets" {
  bucket_prefix = "\${local.name}-assets-"
}

resource "aws_s3_bucket_public_access_block" "assets" {
  bucket                  = aws_s3_bucket.assets.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "assets" {
  bucket = aws_s3_bucket.assets.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "assets" {
  bucket = aws_s3_bucket.assets.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "aws:kms"
    }
  }
}`);
    outs.push(`output "assets_bucket" {\n  description = "Name of the assets bucket"\n  value       = aws_s3_bucket.assets.id\n}`);
  }
  if (o.tfRegistry) {
    main.push(`resource "aws_ecr_repository" "app" {
  name                 = "${n}"
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  encryption_configuration {
    encryption_type = "KMS"
  }
}`);
    outs.push(`output "ecr_repository_url" {\n  description = "ECR repository URL"\n  value       = aws_ecr_repository.app.repository_url\n}`);
  }

  return [
    file('terraform/versions.tf', `terraform {
  required_version = ">= 1.6"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}`),
    file('terraform/backend.tf', `# Create the bucket and the lock table once (bootstrap), then run "terraform init".
terraform {
  backend "s3" {
    bucket         = "REPLACE-${n}-tfstate"
    key            = "${n}/terraform.tfstate"
    region         = "${o.region}"
    dynamodb_table = "REPLACE-${n}-tflock"
    encrypt        = true
  }
}`),
    file('terraform/providers.tf', `provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project     = "${n}"
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}`),
    file('terraform/variables.tf', vars.join('\n\n')),
    file('terraform/main.tf', main.join('\n\n')),
    file('terraform/outputs.tf', outs.join('\n\n') || '# No outputs'),
    file('terraform/terraform.tfvars.example', `environment = "dev"\nregion      = "${o.region}"\n`),
    file('terraform/.tflint.hcl', `plugin "aws" {\n  enabled = true\n  version = "0.34.0"\n  source  = "github.com/terraform-linters/tflint-ruleset-aws"\n}\n\nrule "terraform_naming_convention" {\n  enabled = true\n}\nrule "terraform_documented_variables" {\n  enabled = true\n}\nrule "terraform_documented_outputs" {\n  enabled = true\n}\nrule "terraform_typed_variables" {\n  enabled = true\n}\n`),
    file('terraform/.gitignore', `.terraform/\n*.tfstate\n*.tfstate.*\ncrash.log\n*.tfvars\n!*.tfvars.example\noverride.tf\noverride.tf.json\n.terraform.tfstate.lock.info\n`),
  ];
}

function snakeApp(n: string) {
  return n.replace(/-/g, '_');
}
void snakeApp;

function azure(o: GenOptions) {
  const n = slug(o.appName);
  return [
    file('terraform/versions.tf', `terraform {
  required_version = ">= 1.6"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }
}`),
    file('terraform/backend.tf', `terraform {
  backend "azurerm" {
    resource_group_name  = "REPLACE-tfstate-rg"
    storage_account_name = "REPLACEtfstate"
    container_name       = "tfstate"
    key                  = "${n}.tfstate"
  }
}`),
    file('terraform/providers.tf', `provider "azurerm" {
  features {}
  subscription_id = var.subscription_id
}`),
    file('terraform/variables.tf', `variable "subscription_id" {
  type        = string
  description = "Azure subscription ID"
}

variable "location" {
  type        = string
  description = "Azure region"
  default     = "westeurope"
}

variable "environment" {
  type        = string
  description = "Environment name (dev, staging, prod)"
  default     = "dev"
}`),
    file('terraform/main.tf', `locals {
  name = "${n}-\${var.environment}"
  tags = {
    Project     = "${n}"
    Environment = var.environment
    ManagedBy   = "terraform"
  }
}

resource "azurerm_resource_group" "main" {
  name     = "rg-\${local.name}"
  location = var.location
  tags     = local.tags
}

resource "azurerm_virtual_network" "main" {
  name                = "vnet-\${local.name}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  address_space       = ["10.0.0.0/16"]
  tags                = local.tags
}

resource "azurerm_subnet" "app" {
  name                 = "snet-app"
  resource_group_name  = azurerm_resource_group.main.name
  virtual_network_name = azurerm_virtual_network.main.name
  address_prefixes     = ["10.0.1.0/24"]
}

resource "azurerm_subnet" "data" {
  name                 = "snet-data"
  resource_group_name  = azurerm_resource_group.main.name
  virtual_network_name = azurerm_virtual_network.main.name
  address_prefixes     = ["10.0.2.0/24"]
}
${o.tfCluster ? `
resource "azurerm_kubernetes_cluster" "main" {
  name                = "aks-\${local.name}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  dns_prefix          = local.name
  tags                = local.tags

  default_node_pool {
    name           = "default"
    node_count     = 2
    vm_size        = "Standard_D2s_v5"
    vnet_subnet_id = azurerm_subnet.app.id
  }

  identity {
    type = "SystemAssigned"
  }
}
` : ''}${o.tfBucket ? `
resource "azurerm_storage_account" "assets" {
  name                     = replace("st\${local.name}", "-", "")
  resource_group_name      = azurerm_resource_group.main.name
  location                 = azurerm_resource_group.main.location
  account_tier             = "Standard"
  account_replication_type = "ZRS"
  min_tls_version          = "TLS1_2"
  tags                     = local.tags
}
` : ''}`),
    file('terraform/outputs.tf', `output "resource_group" {\n  description = "Resource group name"\n  value       = azurerm_resource_group.main.name\n}\n\noutput "vnet_id" {\n  description = "Virtual network ID"\n  value       = azurerm_virtual_network.main.id\n}`),
    file('terraform/terraform.tfvars.example', `subscription_id = "00000000-0000-0000-0000-000000000000"\nenvironment     = "dev"\n`),
    file('terraform/.gitignore', `.terraform/\n*.tfstate\n*.tfstate.*\n*.tfvars\n!*.tfvars.example\n`),
  ];
}

function gcp(o: GenOptions) {
  const n = slug(o.appName);
  return [
    file('terraform/versions.tf', `terraform {
  required_version = ">= 1.6"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
}`),
    file('terraform/backend.tf', `terraform {
  backend "gcs" {
    bucket = "REPLACE-${n}-tfstate"
    prefix = "${n}"
  }
}`),
    file('terraform/providers.tf', `provider "google" {
  project = var.project_id
  region  = var.region

  default_labels = {
    project     = "${n}"
    environment = var.environment
    managed_by  = "terraform"
  }
}`),
    file('terraform/variables.tf', `variable "project_id" {
  type        = string
  description = "Google Cloud project ID"
}

variable "region" {
  type        = string
  description = "Google Cloud region"
  default     = "europe-west1"
}

variable "environment" {
  type        = string
  description = "Environment name (dev, staging, prod)"
  default     = "dev"
}`),
    file('terraform/main.tf', `locals {
  name = "${n}-\${var.environment}"
}

resource "google_compute_network" "main" {
  name                    = local.name
  auto_create_subnetworks = false
}

resource "google_compute_subnetwork" "main" {
  name                     = "\${local.name}-subnet"
  ip_cidr_range            = "10.0.0.0/20"
  region                   = var.region
  network                  = google_compute_network.main.id
  private_ip_google_access = true
}
${o.tfCluster ? `
resource "google_container_cluster" "main" {
  name                     = local.name
  location                 = var.region
  network                  = google_compute_network.main.name
  subnetwork               = google_compute_subnetwork.main.name
  remove_default_node_pool = true
  initial_node_count       = 1
  deletion_protection      = var.environment == "prod"
}
` : ''}${o.tfBucket ? `
resource "google_storage_bucket" "assets" {
  name                        = "\${local.name}-assets"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
}
` : ''}`),
    file('terraform/outputs.tf', `output "network" {\n  description = "VPC network name"\n  value       = google_compute_network.main.name\n}`),
    file('terraform/terraform.tfvars.example', `project_id  = "my-project"\nenvironment = "dev"\n`),
    file('terraform/.gitignore', `.terraform/\n*.tfstate\n*.tfstate.*\n*.tfvars\n!*.tfvars.example\n`),
  ];
}

export const terraformRecipe: Recipe = {
  id: 'terraform',
  title: 'Terraform cloud baseline',
  group: 'Infrastructure as Code',
  description: 'Pinned providers, remote encrypted state, tagged resources, private networking and optional EKS/AKS/GKE, database, bucket and registry.',
  options: ['appName', 'cloud', 'region', 'tfVpc', 'tfCluster', 'tfDatabase', 'tfBucket', 'tfRegistry'],
  generate(o: GenOptions) {
    const files = o.cloud === 'azure' ? azure(o) : o.cloud === 'gcp' ? gcp(o) : aws(o);
    files.push(file('terraform/README.md', `# ${o.appName} infrastructure (${o.cloud.toUpperCase()})\n\n\`\`\`bash\ncd terraform\ncp terraform.tfvars.example terraform.tfvars\nterraform init\nterraform plan -out tfplan\nterraform apply tfplan\n\`\`\`\n\nConventions: pinned provider and module versions, remote locked state, no secrets in code, everything tagged, private subnets by default.`));
    return files;
  },
};
