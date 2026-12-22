# The five container apps, and the realm Keycloak starts with.

resource "random_password" "keycloak_admin" {
  length  = 32
  special = false
}

# Keycloak's clients that realtime-hub signs in as.
resource "random_password" "client" {
  for_each = toset(["realtime-hub", "account-deactivation"])
  length   = 40
  special  = false
}

# Signs guest tokens - annotation-store and realtime-hub have to share it.
resource "random_bytes" "guest_key" {
  length = 32
}

locals {
  viewer_url = "https://${azurerm_static_web_app.viewer.default_host_name}"

  # Worked out rather than read off each app, as they need each other's.
  domain = azapi_resource.environment.output.properties.defaultDomain
  urls = {
    for name in ["tiler", "annotation-store", "messaging", "realtime-hub", "keycloak"] :
    name => "https://diss-${name}.${local.domain}"
  }

  # auth/realm/diss-realm.json without what's only for dev: no alice, bob or
  # carol with the password "password", secrets of its own, and sign-in that
  # only goes back to the viewer.
  dev_realm = jsondecode(file("${path.module}/../auth/realm/diss-realm.json"))
  realm = merge(local.dev_realm, {
    bruteForceProtected = true
    # Accounts are made in the admin console.
    registrationAllowed = false
    users               = [for user in local.dev_realm.users : user if can(user.serviceAccountClientId)]
    # A client that isn't in client_overrides fails here, rather than going out
    # with its dev settings.
    clients = [for client in local.dev_realm.clients : merge(client, local.client_overrides[client.clientId])]
  })
  client_overrides = {
    image-viewer = {
      redirectUris = ["${local.viewer_url}/*"]
      webOrigins   = [local.viewer_url]
      attributes = {
        "pkce.code.challenge.method" = "S256"
        "post.logout.redirect.uris"  = "${local.viewer_url}/*"
      }
    }
    realtime-hub         = { secret = random_password.client["realtime-hub"].result }
    account-deactivation = { secret = random_password.client["account-deactivation"].result }
  }

  db_host = azurerm_postgresql_flexible_server.main.fqdn
  # B1ms only leaves 35 connections, and two copies of everything run for a
  # moment during a deploy: 5 + 5 here and 7 for Keycloak, twice.
  db_login = "Host=${local.db_host};Username=${azurerm_postgresql_flexible_server.main.administrator_login};Password=${random_password.db.result};SSL Mode=Require;Maximum Pool Size=5"

  metadata  = { Auth__MetadataAddress = "${local.urls["keycloak"]}/auth/realms/diss/.well-known/openid-configuration" }
  store     = { AnnotationStore__BaseUrl = "${local.urls["annotation-store"]}/" }
  cors      = { Cors__Origins__0 = local.viewer_url }
  guest_key = { GuestTokens__SigningKey = random_bytes.guest_key.base64 }

  # One copy of each at most: the hub keeps who's connected in memory, and the
  # two with a database migrate it when they start.
  apps = {
    tiler = {
      cpu     = 1, memory = "2Gi", min = 0
      env     = local.cors
      secrets = {}
    }
    # Putting 20,000 deleted rows back took it to 491MiB of 512 and it was
    # killed on the next request. Memory only comes paired with CPU.
    annotation-store = {
      cpu     = 0.5, memory = "1Gi", min = 0
      env     = merge(local.cors, local.metadata)
      secrets = merge(local.guest_key, { ConnectionStrings__AnnotationStore = "${local.db_login};Database=annotationstore" })
    }
    messaging = {
      cpu     = 0.25, memory = "0.5Gi", min = 0
      env     = merge(local.cors, local.metadata, local.store)
      secrets = { ConnectionStrings__Messaging = "${local.db_login};Database=messaging" }
    }
    realtime-hub = {
      cpu = 0.25, memory = "0.5Gi", min = 1
      env = merge(local.cors, local.metadata, local.store, {
        # Guest passes are limited per address, and without this everyone has the ingress's.
        ASPNETCORE_FORWARDEDHEADERS_ENABLED = "true"
      })
      secrets = merge(local.guest_key, {
        Auth__AdminClientSecret        = random_password.client["realtime-hub"].result
        Auth__DeactivationClientSecret = random_password.client["account-deactivation"].result
      })
    }
    keycloak = {
      cpu = 0.5, memory = "1Gi", min = 1
      env = {
        KC_BOOTSTRAP_ADMIN_USERNAME = "admin"
        KC_DB                       = "postgres"
        KC_DB_URL                   = "jdbc:postgresql://${local.db_host}:5432/keycloak?sslmode=require"
        KC_DB_USERNAME              = azurerm_postgresql_flexible_server.main.administrator_login
        KC_DB_POOL_MAX_SIZE         = "7"
        KC_CACHE                    = "local"
        KC_HOSTNAME                 = "${local.urls["keycloak"]}/auth"
        KC_HTTP_RELATIVE_PATH       = "/auth"
        KC_HTTP_ENABLED             = "true"
        KC_PROXY_HEADERS            = "xforwarded"
      }
      secrets = {
        KC_BOOTSTRAP_ADMIN_PASSWORD = random_password.keycloak_admin.result
        KC_DB_PASSWORD              = random_password.db.result
        REALM                       = jsonencode(local.realm)
      }
    }
  }
}

resource "azurerm_container_app" "main" {
  for_each                     = local.apps
  name                         = "diss-${each.key}"
  resource_group_name          = local.group
  container_app_environment_id = azapi_resource.environment.id
  revision_mode                = "Single"
  workload_profile_name        = "Consumption"

  ingress {
    external_enabled = true
    target_port      = 8080
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  registry {
    server               = azurerm_container_registry.main.login_server
    username             = azurerm_container_registry.main.admin_username
    password_secret_name = "registry"
  }

  secret {
    name  = "registry"
    value = azurerm_container_registry.main.admin_password
  }

  # Secret names can't have capitals or underscores.
  dynamic "secret" {
    for_each = each.value.secrets
    content {
      name  = lower(replace(replace(secret.key, "__", "-"), "_", "-"))
      value = secret.value
    }
  }

  template {
    min_replicas = each.value.min
    max_replicas = 1

    dynamic "volume" {
      for_each = each.key == "tiler" ? [1] : []
      content {
        name         = "slides"
        storage_type = "AzureFile"
        storage_name = azurerm_container_app_environment_storage.slides.name
      }
    }

    container {
      name   = each.key
      cpu    = each.value.cpu
      memory = each.value.memory
      image = (each.key == "keycloak"
        ? "quay.io/keycloak/keycloak:26.3"
      : "${azurerm_container_registry.main.login_server}/diss-${each.key}:${var.image_tag}")

      # The realm's imported the first time it starts, and skipped after.
      command = each.key == "keycloak" ? ["/bin/bash", "-c", replace(<<-EOT
        mkdir -p /opt/keycloak/data/import
        printf '%s' "$REALM" > /opt/keycloak/data/import/diss-realm.json
        exec /opt/keycloak/bin/kc.sh start --import-realm
      EOT
      , "\r\n", "\n")] : null

      # Its first start took 200s with half a CPU, and the default check gives
      # up at 240 - which could be part way through making its tables.
      dynamic "startup_probe" {
        for_each = each.key == "keycloak" ? [1] : []
        content {
          transport               = "TCP"
          port                    = 8080
          interval_seconds        = 20
          failure_count_threshold = 30
        }
      }

      dynamic "volume_mounts" {
        for_each = each.key == "tiler" ? [1] : []
        content {
          name = "slides"
          path = "/app/data"
        }
      }

      dynamic "env" {
        for_each = each.value.env
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = each.value.secrets
        content {
          name        = env.key
          secret_name = lower(replace(replace(env.key, "__", "-"), "_", "-"))
        }
      }
    }
  }

  depends_on = [azurerm_postgresql_flexible_server_database.main]
}
