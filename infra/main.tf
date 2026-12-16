# Option A in docs/azure.md: the network, database, registry and Container Apps
# environment. The apps themselves are in apps.tf.

terraform {
  required_version = ">= 1.9"

  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 5.16" }
    azapi   = { source = "Azure/azapi", version = "~> 2.14" }
    random  = { source = "hashicorp/random", version = "~> 3.9" }
  }

  # shortcut: state is a local file, move it to a storage account before
  # anyone else runs this. It has every password in it - never commit it.
}

# The subscription comes from ARM_SUBSCRIPTION_ID - see README.md.
provider "azurerm" {
  features {}
  # Registering providers needs rights on the whole subscription, and the
  # ones used here already are.
  resource_provider_registrations = "none"
}

data "azurerm_resource_group" "main" {
  name = var.resource_group_name
}

locals {
  group    = data.azurerm_resource_group.main.name
  location = data.azurerm_resource_group.main.location
}

# Registry, database and Static Web App names are unique across all of Azure.
resource "random_string" "suffix" {
  length  = 6
  upper   = false
  special = false
}

# --- Network ---

resource "azurerm_virtual_network" "main" {
  name                = "vnet-diss"
  resource_group_name = local.group
  location            = local.location
  address_space       = ["10.0.0.0/24"]
}

resource "azurerm_subnet" "apps" {
  name                 = "snet-apps"
  resource_group_name  = local.group
  virtual_network_name = azurerm_virtual_network.main.name
  address_prefixes     = ["10.0.0.0/27"]

  delegation {
    name = "container-apps"
    service_delegation {
      name    = "Microsoft.App/environments"
      actions = ["Microsoft.Network/virtualNetworks/subnets/join/action"]
    }
  }
}

resource "azurerm_subnet" "db" {
  name                 = "snet-db"
  resource_group_name  = local.group
  virtual_network_name = azurerm_virtual_network.main.name
  address_prefixes     = ["10.0.0.32/28"]

  # Azure adds this one itself when Postgres goes in.
  service_endpoint {
    service = "Microsoft.Storage"
  }

  delegation {
    name = "postgres"
    service_delegation {
      name    = "Microsoft.DBforPostgreSQL/flexibleServers"
      actions = ["Microsoft.Network/virtualNetworks/subnets/join/action"]
    }
  }
}

resource "azurerm_network_security_group" "db" {
  name                = "nsg-db"
  resource_group_name = local.group
  location            = local.location

  security_rule {
    name                       = "postgres-from-apps"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_address_prefix      = "10.0.0.0/27"
    source_port_range          = "*"
    destination_address_prefix = "*"
    destination_port_range     = "5432"
  }

  # The default rules let anything in the VNet through.
  security_rule {
    name                       = "deny-rest-of-vnet"
    priority                   = 200
    direction                  = "Inbound"
    access                     = "Deny"
    protocol                   = "*"
    source_address_prefix      = "VirtualNetwork"
    source_port_range          = "*"
    destination_address_prefix = "*"
    destination_port_range     = "*"
  }
}

resource "azurerm_subnet_network_security_group_association" "db" {
  subnet_id                 = azurerm_subnet.db.id
  network_security_group_id = azurerm_network_security_group.db.id
}

resource "azurerm_private_dns_zone" "db" {
  name                = "diss.private.postgres.database.azure.com"
  resource_group_name = local.group
}

resource "azurerm_private_dns_zone_virtual_network_link" "db" {
  name                = "vnet-diss"
  private_dns_zone_id = azurerm_private_dns_zone.db.id
  virtual_network_id  = azurerm_virtual_network.main.id
}

# --- Postgres ---

resource "random_password" "db" {
  length      = 32
  special     = false
  min_lower   = 1
  min_upper   = 1
  min_numeric = 1
}

# shortcut: all three databases share this login, as the server can't be
# reached from here to make more. Give each its own before real data goes in.
resource "azurerm_postgresql_flexible_server" "main" {
  name                          = "diss-db-${random_string.suffix.result}"
  resource_group_name           = local.group
  location                      = local.location
  version                       = "17"
  sku_name                      = "B_Standard_B1ms"
  storage_mb                    = 32768
  backup_retention_days         = 7
  delegated_subnet_id           = azurerm_subnet.db.id
  private_dns_zone_id           = azurerm_private_dns_zone.db.id
  public_network_access_enabled = false
  administrator_login           = "diss"
  administrator_password        = random_password.db.result

  lifecycle {
    # Azure picks one.
    ignore_changes = [zone]
  }

  depends_on = [
    azurerm_private_dns_zone_virtual_network_link.db,
    azurerm_subnet_network_security_group_association.db,
  ]
}

resource "azurerm_postgresql_flexible_server_database" "main" {
  for_each  = toset(["annotationstore", "messaging", "keycloak"])
  name      = each.key
  server_id = azurerm_postgresql_flexible_server.main.id
}

# --- Registry ---

# Its own admin login rather than a managed identity, which needs a role
# assignment, and Contributor can't make those.
resource "azurerm_container_registry" "main" {
  name                = "diss${random_string.suffix.result}"
  resource_group_name = local.group
  location            = local.location
  sku                 = "Basic"
  admin_enabled       = true
}

# --- Slides ---

# Mounted by the tiler rather than built into its image: all of them are 7 GB,
# and Container Apps stops at 8 for an image and its logs.
resource "azurerm_storage_account" "slides" {
  name                            = "dissslides${random_string.suffix.result}"
  resource_group_name             = local.group
  location                        = local.location
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  allow_nested_items_to_be_public = false
}

resource "azurerm_storage_share" "slides" {
  name               = "slides"
  storage_account_id = azurerm_storage_account.slides.id
  # GB. Only what's used is paid for.
  quota = 50
}

resource "azurerm_container_app_environment_storage" "slides" {
  name                         = "slides"
  container_app_environment_id = azapi_resource.environment.id
  account_name                 = azurerm_storage_account.slides.name
  access_key                   = azurerm_storage_account.slides.primary_access_key
  share_name                   = azurerm_storage_share.slides.name
  access_mode                  = "ReadOnly"
}

# --- Logs and traces ---

resource "azurerm_log_analytics_workspace" "main" {
  name                = "log-diss"
  resource_group_name = local.group
  location            = local.location
  sku                 = "PerGB2018"
  retention_in_days   = 30
  # About 6 GB a month, and the first 5 are free. It stops taking logs for
  # the day past this, rather than running up a bill.
  daily_quota_gb = 0.2
}

resource "azurerm_application_insights" "main" {
  name                = "appi-diss"
  resource_group_name = local.group
  location            = local.location
  workspace_id        = azurerm_log_analytics_workspace.main.id
  application_type    = "web"
}

# --- Container Apps environment ---

# azapi, since azurerm has no settings for the OpenTelemetry agent. A preview
# version, as the stable ones don't have them either.
resource "azapi_resource" "environment" {
  type      = "Microsoft.App/managedEnvironments@2025-10-02-preview"
  name      = "cae-diss"
  parent_id = data.azurerm_resource_group.main.id
  location  = local.location

  body = {
    properties = {
      vnetConfiguration = {
        infrastructureSubnetId = azurerm_subnet.apps.id
        internal               = false
      }
      workloadProfiles = [{ name = "Consumption", workloadProfileType = "Consumption" }]
      appLogsConfiguration = {
        destination               = "log-analytics"
        logAnalyticsConfiguration = { customerId = azurerm_log_analytics_workspace.main.workspace_id }
      }
      # Traces and logs only - the agent can't send metrics here.
      openTelemetryConfiguration = {
        tracesConfiguration = { destinations = ["appInsights"] }
        logsConfiguration   = { destinations = ["appInsights"] }
      }
    }
  }

  sensitive_body = {
    properties = {
      appLogsConfiguration = {
        logAnalyticsConfiguration = { sharedKey = azurerm_log_analytics_workspace.main.primary_shared_key }
      }
      appInsightsConfiguration = { connectionString = azurerm_application_insights.main.connection_string }
    }
  }

  response_export_values = ["properties.defaultDomain"]
}

# --- Viewer ---

# Free tier isn't in UK South. This is only where its settings are kept, the
# files are served from a CDN.
resource "azurerm_static_web_app" "viewer" {
  name                = "diss-viewer-${random_string.suffix.result}"
  resource_group_name = local.group
  location            = "westeurope"
  sku_tier            = "Free"
  sku_size            = "Free"
}
