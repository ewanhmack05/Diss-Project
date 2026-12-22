# What goes out, worked out against made-up Azure resources: no sign-in, no
# cost. Run with `terraform test`.

mock_provider "azurerm" {
  mock_data "azurerm_resource_group" {
    defaults = {
      id       = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/test"
      location = "uksouth"
    }
  }
  mock_resource "azurerm_static_web_app" {
    defaults = { default_host_name = "viewer.test" }
  }
  mock_resource "azurerm_subnet" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/test/providers/Microsoft.Network/virtualNetworks/v/subnets/s" }
  }
  mock_resource "azurerm_virtual_network" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/test/providers/Microsoft.Network/virtualNetworks/v" }
  }
  mock_resource "azurerm_network_security_group" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/test/providers/Microsoft.Network/networkSecurityGroups/n" }
  }
  mock_resource "azurerm_private_dns_zone" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/test/providers/Microsoft.Network/privateDnsZones/z" }
  }
  mock_resource "azurerm_postgresql_flexible_server" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/test/providers/Microsoft.DBforPostgreSQL/flexibleServers/p" }
  }
  mock_resource "azurerm_storage_account" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/test/providers/Microsoft.Storage/storageAccounts/slides" }
  }
  mock_resource "azurerm_log_analytics_workspace" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/test/providers/Microsoft.OperationalInsights/workspaces/w" }
  }
}

mock_provider "azapi" {
  mock_resource "azapi_resource" {
    defaults = {
      id     = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/test/providers/Microsoft.App/managedEnvironments/e"
      output = { properties = { defaultDomain = "env.test" } }
    }
  }
}

variables {
  resource_group_name = "test"
  image_tag           = "1"
}

run "deployed" {
  assert {
    condition     = alltrue([for user in local.realm.users : can(user.serviceAccountClientId)])
    error_message = "A dev user with a known password is in the deployed realm."
  }

  assert {
    condition     = local.realm.registrationAllowed == false
    error_message = "Anyone could sign up on the deployed site."
  }

  assert {
    condition     = length(local.realm.users) == 2
    error_message = "The realm needs both service accounts, or the Users tab and Deactivate account stop working."
  }

  assert {
    condition     = !strcontains(nonsensitive(jsonencode(local.apps)), "-dev-secret")
    error_message = "A dev client secret is going out."
  }

  assert {
    condition     = !strcontains(nonsensitive(jsonencode(local.apps)), jsondecode(file("../realtime-hub/appsettings.json")).GuestTokens.SigningKey)
    error_message = "The dev guest signing key is going out."
  }

  assert {
    condition     = [for client in local.realm.clients : client.redirectUris if client.publicClient] == [["https://viewer.test/*"]]
    error_message = "Sign-in should only go back to the viewer."
  }

  assert {
    condition     = alltrue([for name, app in local.apps : app.env.Cors__Origins__0 == "https://viewer.test" if name != "keycloak"])
    error_message = "Every service should only take requests from the viewer."
  }

  assert {
    condition = (one(azurerm_container_app.main["tiler"].template[0].container[0].volume_mounts).path == "/app/data"
    && one(azurerm_container_app.main["tiler"].template[0].volume).storage_name == "slides")
    error_message = "The tiler needs the slides mounted where it looks for them, or it has none."
  }

  # Anything left out here falls back to a dev default in appsettings.json.
  assert {
    condition = alltrue([
      for secret in ["GuestTokens__SigningKey", "Auth__AdminClientSecret", "Auth__DeactivationClientSecret"] :
      contains(keys(local.apps["realtime-hub"].secrets), secret)
    ]) && contains(keys(local.apps["annotation-store"].secrets), "GuestTokens__SigningKey")
    error_message = "A service would run on the dev secret in its appsettings.json."
  }

  # A Windows checkout can have CRLF line endings, and bash would keep the \r.
  assert {
    condition     = !strcontains(jsonencode(azurerm_container_app.main["keycloak"].template[0].container[0].command), "\\r")
    error_message = "Keycloak's start command has Windows line endings, so it wouldn't start."
  }
}
