variable "region" {
  type        = string
  description = "AWS region"
  default     = "eu-west-3"
}

variable "vpc_cidr" {
  type        = string
  description = "CIDR of the VPC"
  default     = "10.0.0.0/16"
}

variable "ami_id" {
  type        = string
  description = "AMI used by the web tier"
}

variable "unused_flag" {
  type = bool
}
