using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using RealtimeHub.Auth;

namespace RealtimeHub.Tests;

// The secrets in the repo only work on a dev machine. See Auth/DevSecrets.cs.
public class DevSecretsTests
{
    private static readonly string[] Settings = ["GuestTokens:SigningKey", "Auth:AdminClientSecret", "Auth:DeactivationClientSecret"];

    private static IConfiguration File(string name) =>
        new ConfigurationBuilder().AddJsonFile(Path.Combine(SourceDirectory(), "..", name)).Build();

    private static string SourceDirectory([System.Runtime.CompilerServices.CallerFilePath] string path = "") => Path.GetDirectoryName(path)!;

    private static Exception? Start(string environment, Dictionary<string, string?> values) => Record.Exception(() =>
        DevSecrets.Refuse(new ConfigurationBuilder().AddInMemoryCollection(values).Build(), new Environment(environment)));

    private static Dictionary<string, string?> Own() => Settings.ToDictionary(s => s, s => (string?)"my own");

    [Fact]
    public void EachCommittedSecret_StopsItStarting_OutsideDevelopment()
    {
        var committed = File("appsettings.Development.json");
        foreach (var setting in Settings)
        {
            var values = Own();
            values[setting] = committed[setting];
            Assert.Contains(setting, Start("Production", values)!.Message);
            Assert.Null(Start("Development", values));
            values["AllowDevSecrets"] = "true";
            Assert.Null(Start("Production", values));

            values[setting] = null;
            Assert.Contains("isn't set", Start("Production", values)!.Message);
            Assert.Null(File("appsettings.json")[setting]);
        }
        Assert.Null(Start("Production", Own()));
    }

    private class Environment(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;
        public string ApplicationName { get; set; } = "";
        public string ContentRootPath { get; set; } = "";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
