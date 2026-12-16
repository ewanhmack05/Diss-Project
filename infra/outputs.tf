output "viewer_url" {
  value = local.viewer_url
}

output "service_urls" {
  value = local.urls
}

output "registry" {
  value = azurerm_container_registry.main.name
}

output "registry_server" {
  value = azurerm_container_registry.main.login_server
}

output "slides_account" {
  value = azurerm_storage_account.slides.name
}

output "slides_key" {
  value     = azurerm_storage_account.slides.primary_access_key
  sensitive = true
}

output "keycloak_admin_password" {
  value     = random_password.keycloak_admin.result
  sensitive = true
}

output "viewer_deploy_token" {
  value     = azurerm_static_web_app.viewer.api_key
  sensitive = true
}
