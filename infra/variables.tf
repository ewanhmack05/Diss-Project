variable "resource_group_name" {
  description = "An existing resource group. Everything goes in it, in its region."
  type        = string
  default     = "rg-uni-project-emk"
}

variable "image_tag" {
  description = "Which build of the service images to run. deploy.py sets it, in image_tag.auto.tfvars."
  type        = string
}
