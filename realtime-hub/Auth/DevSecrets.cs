namespace RealtimeHub.Auth;

// The secrets in appsettings.Development.json and auth/realm/diss-realm.json
// are in the repo for anyone to read. With them you can make a guest pass for
// any session, or turn anyone's account off.
public static class DevSecrets
{
    private static readonly (string Setting, string Dev)[] Secrets =
    [
        ("GuestTokens:SigningKey", "iJWOQqjfKuNRYB3XfFx7ey9INaa9WbEvvZHK43y9Roo="),
        ("Auth:AdminClientSecret", "realtime-hub-dev-secret"),
        ("Auth:DeactivationClientSecret", "account-deactivation-dev-secret"),
    ];

    // Won't start without all three outside Development, or with these ones
    // unless AllowDevSecrets says so, as the root docker-compose.yml does.
    public static void Refuse(IConfiguration config, IHostEnvironment environment)
    {
        if (environment.IsDevelopment()) return;
        var allowed = config.GetValue<bool>("AllowDevSecrets");
        foreach (var (setting, dev) in Secrets)
        {
            var value = config[setting]?.Trim();
            if (string.IsNullOrEmpty(value)) throw new InvalidOperationException($"{setting} isn't set");
            if (value == dev && !allowed) throw new InvalidOperationException($"{setting} is the dev one from the repo. Set your own");
        }
    }
}
