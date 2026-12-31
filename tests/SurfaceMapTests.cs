using System;
using System.Numerics;
using AtlasSense;
using static CoreTests;

internal static class SurfaceMapTests
{
    public static readonly Action[] Cases =
    {
        SurfaceTranslation, SurfaceQuarterTurn, SurfaceFullPose, SurfaceFrameConsensus,
        SurfaceInvalidInputs, SurfaceIsolation, SurfaceExpiry, SurfaceCapacity, SurfaceLongRun
    };

    private const string Frame = "plaza";
    private static readonly Quaternion Identity = Quaternion.Identity;
    private static readonly Vector3 Target = new Vector3(1, -0.5f, 3);

    private static bool Observe(SurfaceMap map, double t, params Vector3[] points) =>
        map.Integrate(Frame, t, Vector3.Zero, Identity, points);

    private static void SurfaceTranslation()
    {
        var map = new SurfaceMap();
        var lens = new CameraProjection(640, 480, 360, 360, 320, 240);
        Check(lens.TryUnproject(440, 300, 3, out var p));
        Check(Observe(map, 0, p));
        // Phone moves 0.5 m right and 1 m forward. The same point has
        // different pixel coordinates and depth, but its world XYZ stays fixed.
        Check(lens.TryUnproject(410, 330, 2, out var q));
        var camera = new Vector3(0.5f, 0, 1);
        Check(map.Integrate(Frame, 0.1, camera, Identity, new[] { q }));
        var visible = new Vector3[4];
        Check(map.CopyVisible(Frame, 0.1, visible) == 1);
        Near(Vector3.Distance(visible[0], Target), 0);
        Near(SpatialCue.From(visible[0], camera, 0).DistanceMeters, q.Length());
    }

    private static void SurfaceQuarterTurn()
    {
        var map = new SurfaceMap();
        Check(Observe(map, 0, Target));
        var right = Quaternion.CreateFromAxisAngle(Vector3.UnitY, (float)Math.PI / 2);
        var camera = new Vector3(-1, -0.5f, 3);
        Check(map.Integrate(Frame, 0.1, camera, right, new[] { 2 * Vector3.UnitZ }));
        var visible = new Vector3[2];
        Check(map.CopyVisible(Frame, 0.1, visible) == 1);
        Near(Vector3.Distance(visible[0], Target), 0);
        Near(SpatialCue.From(visible[0], camera, 90).AzimuthDegrees, 0);
    }

    private static void SurfaceFullPose()
    {
        var map = new SurfaceMap();
        var visible = new Vector3[8];
        Check(Observe(map, 0, Target));
        for (int i = 1; i <= 100; i++)
        {
            float t = i / 100f;
            var camera = new Vector3(-t, 0.25f * t, t);
            var pose = Quaternion.CreateFromYawPitchRoll(0.6f * t, 0.3f * t, -0.4f * t);
            var local = Vector3.Transform(Target - camera, Quaternion.Inverse(pose));
            Check(map.Integrate(Frame, t, camera, pose, new[] { local }));
            Check(map.CopyVisible(Frame, t, visible) == 1);
            Near(Vector3.Distance(visible[0], Target), 0);
        }
    }

    private static void SurfaceFrameConsensus()
    {
        var map = new SurfaceMap();
        var visible = new Vector3[4];
        var jitter = Vector3.UnitX * 0.04f;
        Check(Observe(map, 1, Target, Target, Target + jitter));
        Check(!Observe(map, 1, Target));
        Check(!Observe(map, 0.5, Target));
        Check(map.CopyVisible(Frame, 1, visible) == 0);
        Check(Observe(map, 1.1, Target + jitter, Target + jitter, Target));
        Check(map.CopyVisible(Frame, 1.1, visible) == 1);
        Near(Vector3.Distance(visible[0], Target + jitter / 2), 0);
        visible[0] = default;
        Check(map.CopyVisible(Frame, 1.1, visible) == 1 && visible[0] != default);
    }

    private static void SurfaceInvalidInputs()
    {
        Reject(() => new SurfaceMap(0));
        Reject(() => new SurfaceMap(65537));
        var map = new SurfaceMap();
        var batch = new[] { Target };
        Check(!map.Integrate(" ", 0, Vector3.Zero, Identity, batch));
        Check(!map.Integrate(Frame, 0, Vector3.Zero, Identity, null));
        Check(!Observe(map, 0));
        foreach (double bad in new[] { double.NaN, double.PositiveInfinity, -0.1 })
            Check(!Observe(map, bad, Target));
        foreach (var pose in new[] { default, new Quaternion(0, 0, 1, 1), new Quaternion(float.NaN, 0, 0, 1) })
            Check(!map.Integrate(Frame, 0, Vector3.Zero, pose, batch));
        foreach (float bad in new[] { float.NaN, float.PositiveInfinity, float.MaxValue })
        {
            Check(!map.Integrate(Frame, 0, new Vector3(bad, 0, 0), Identity, batch));
            Check(!Observe(map, 0, new Vector3(0, bad, 2), new Vector3(bad, 0, 2)));
        }
        foreach (float z in new[] { -1f, 0, 0.29f, 5.01f, float.NaN, float.PositiveInfinity })
            Check(!Observe(map, 0, z * Vector3.UnitZ));
        for (int i = 0; i < 2; i++)
            Check(Observe(map, i, Target, -Target, new Vector3(float.NaN), Vector3.UnitZ * 0.3f, Vector3.UnitZ * 5));
        Check(map.CopyVisible(Frame, 1, new Vector3[12]) == 3);
    }

    private static void SurfaceIsolation()
    {
        var map = new SurfaceMap();
        var visible = new Vector3[2];
        Check(Observe(map, 1, Target) && Observe(map, 2, Target));
        Check(map.CopyVisible("other", 3, visible) == 0);
        Check(!map.Integrate("other", 3, Vector3.Zero, Identity, new[] { Target }));
        Check(map.CopyVisible(Frame, 2, visible) == 1);
        map.Clear();
        Check(map.CopyVisible(Frame, 3, visible) == 0);
        Check(map.Integrate("other", 0, Vector3.Zero, Identity, new[] { Target }));
        Check(map.CopyVisible("other", 0, visible) == 0);
        Check(!Observe(map, 4, Target));
        Check(map.Integrate("other", 0.2, Vector3.Zero, Identity, new[] { Target }));
        Check(map.CopyVisible("other", 0.2, visible) == 1);
    }

    private static void SurfaceExpiry()
    {
        var map = new SurfaceMap();
        var visible = new Vector3[4];
        Check(Observe(map, 0, Target) && Observe(map, 1, Target));
        Check(map.CopyVisible(Frame, 0.5, visible) == 0);
        Check(map.CopyVisible(Frame, double.NaN, visible) == 0);
        Check(map.CopyVisible(Frame, double.PositiveInfinity, visible) == 0);
        Check(map.CopyVisible(Frame, 2.999, visible) == 1);
        Check(map.CopyVisible(Frame, 3, visible) == 0);
        Check(!Observe(map, 2.5, Target));
        Check(Observe(map, 3, Target));
        Check(map.CopyVisible(Frame, 3, visible) == 0);
        // Expiry also runs on ingest when no presentation pass intervenes.
        Check(Observe(map, 5, Target));
        Check(map.CopyVisible(Frame, 5, visible) == 0);
    }

    private static void SurfaceCapacity()
    {
        var map = new SurfaceMap(2);
        var a = Target;
        var b = Target + Vector3.UnitX;
        var c = Target - Vector3.UnitX;
        var buffer = new Vector3[4];
        Check(Observe(map, 0, a, b, c) && Observe(map, 0.1, a, b, c));
        Check(map.CopyVisible(Frame, 0.1, buffer) == 2);
        Check(buffer[0] == b && buffer[1] == a);
        Check(Observe(map, 0.2, a, c));
        Check(map.CopyVisible(Frame, 0.2, buffer) == 1 && buffer[0] == a);
        Check(Observe(map, 0.3, c));
        var single = new Vector3[1];
        Check(map.CopyVisible(Frame, 0.3, single) == 1 && single[0] == c);
        Check(map.CopyVisible(Frame, 0.3, null) == 0);
        Check(map.CopyVisible(Frame, 0.3, Array.Empty<Vector3>()) == 0);
        Check(map.CopyVisible(Frame, 0.3, buffer) == 2);
    }

    private static void SurfaceLongRun()
    {
        var map = new SurfaceMap();
        var visible = new Vector3[SurfaceMap.DefaultCapacity + 1];
        var grid = new Vector3[300];
        for (int i = 0; i < grid.Length; i++)
            grid[i] = new Vector3((i % 20 - 10) * 0.25f, (i / 20 - 7) * 0.25f, 3);
        for (int i = 0; i < 200; i++)
        {
            double t = i / 10.0;
            Check(map.Integrate(Frame, t, i * 0.25f * Vector3.UnitX, Identity, grid));
            int count = map.CopyVisible(Frame, t, visible);
            Check(count < visible.Length && (i == 0 ? count == 0 : count >= 19 * 15));
        }
        Check(map.CopyVisible(Frame, 22, visible) == 0);
    }
}
