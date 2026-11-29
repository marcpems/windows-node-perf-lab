using System;
using System.IO;
using System.Security.Cryptography;

// Host-side adapter for an offline two-runner build. Never execute a target PE.
class Consume {
    static string Digest(string file) {
        using (var stream = File.OpenRead(file))
        using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "");
    }

    static int Main(string[] args) {
        if (args.Length != 2) throw new ArgumentException("expected generator, output");
        var root = Environment.GetEnvironmentVariable("SNAPSHOT_RETURN");
        var source = Path.Combine(root, "node_snapshot.cc");
        var manifest = File.ReadAllLines(Path.Combine(root, "sha256.txt"));
        if (manifest.Length != 2 || !String.Equals(Digest(args[0]), manifest[0], StringComparison.OrdinalIgnoreCase) ||
            !String.Equals(Digest(source), manifest[1], StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("source does not belong to this generator");
        File.Copy(source, args[1], true);
        Console.WriteLine("Used Arm-generated snapshot " + manifest[1] + " from generator " + manifest[0]);
        return 0;
    }
}
