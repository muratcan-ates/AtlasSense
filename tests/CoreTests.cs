using System;
using System.Linq;
using System.Numerics;
using AtlasSense;
using static AtlasSense.MemoryLayer;
using static AtlasSense.MemoryChange;

internal static class CoreTests
{
    private static readonly Vector3 Origin = Vector3.Zero;
    private static readonly Vector3 Right = Vector3.UnitX;
    private static readonly Vector3 Forward = Vector3.UnitZ;

    private static void Main()
    {
        var tests = new Action[]
        {
            DetectionScores, AutomaticLayers, NoAutomaticPalace,
            StableLayerIds, InstantPrivacy, ExpiryBoundaries, TemporaryMovement, LandmarkCorroboration,
            ConflictingEvidence, BadObservations, ListenerRotation, VerticalAndCoincident, ProjectCone, InvalidDepth
        }.Concat(PalaceTests.Cases).Concat(ClassifierTests.Cases).Concat(DepthTests.Cases)
         .Concat(PalaceReviewTests.Cases).Concat(SurfaceMapTests.Cases).ToArray();
        foreach (var test in tests)
        {
            test();
            Console.WriteLine("PASS " + test.Method.Name);
        }
        Console.WriteLine($"{tests.Length} core tests passed.");
    }

    private static void DetectionScores()
    {
        foreach (float score in new[] { -1f, .599f, 1.01f, float.NaN, float.NegativeInfinity, float.PositiveInfinity })
            Check(!DetectionCandidate.TryCreate("door", score, out _));
        foreach (string label in new[] { null, "   ", "N/A", new string('x', 65) })
            Check(!DetectionCandidate.TryCreate(label, 1, out _));
        Check(DetectionCandidate.TryCreate("cup", .6f, out var cup) && cup.Kind == DetectionKind.Temporary);
    }

    private static void AutomaticLayers()
    {
        foreach (string label in new[] { "person", "cat", "YAYA", "İNSAN", "dog" })
        {
            Check(DetectionCandidate.TryCreate(label, .8f, out var live));
            Check(live.Kind == DetectionKind.Instant && live.StorageLayer == Instant);
        }
        foreach (string label in new[] { "traffic cone", "barrier", "car", "trash can", "unknown" })
            Check(DetectionCandidate.TryCreate(label, .8f, out var item) &&
                item.Kind == DetectionKind.Temporary && item.StorageLayer == Temporary);
        Check(DetectionCandidate.TryCreate("car", .8f, out var car, isMoving: true) && car.StorageLayer == Instant);
        Check(DetectionCandidate.TryCreate("bench", 1, out var moving, isMoving: true) &&
            moving.Kind == DetectionKind.Instant);
    }

    private static void NoAutomaticPalace()
    {
        var memory = new SpatialMemory();
        var palace = new MemoryPalace("Test", "map");
        foreach (string label in new[] { "traffic_light", "fire hydrant", "stop-sign", "bench", "BİNA GİRİŞİ", "storefront", "mağaza cephesi" })
        {
            Check(DetectionCandidate.TryCreate(label, 1, out var marker));
            Check(marker.Kind == DetectionKind.LandmarkCandidate && marker.StorageLayer == Temporary);
            memory.Observe(label, marker.StorageLayer, Forward, 1);
            Check(memory.TryGet(label, 1, out var entry));
            Reject(() => palace.Add("map", entry, label));
        }
        Check(palace.Count == 0 && memory.Snapshot(301).Length == 0);
    }

    private static void StableLayerIds()
    {
        Check((int)Instant == 1 && (int)Temporary == 2 && (int)Persistent == 3);
    }

    private static void InstantPrivacy()
    {
        var memory = new SpatialMemory();
        Check(memory.Observe("track-1", Instant, Origin, 0) == Added);
        Check(memory.Observe("track-1", Instant, Right, 1) == Updated);
        memory.Observe("cone", Temporary, Forward, 1);
        memory.Observe("corner", Persistent, Right, 1);
        Check(memory.Snapshot(1).Length == 3);
        Check(memory.TryGet("track-1", 1, out var track) && track.Position == Right);
        Reject(() => memory.Observe("track-1", Persistent, Origin, 1));
        var exported = memory.Export(1);
        Check(exported.Length == 2 && exported.All(e => e.Id != "track-1"));
        exported[0] = default;
        Check(memory.Export(1).All(e => e.Id != null));
    }

    private static void ExpiryBoundaries()
    {
        var memory = new SpatialMemory(2, 10);
        memory.Observe("track-2", Instant, Origin, 0);
        memory.Observe("cone", Temporary, Right, 0);
        memory.Observe("corner", Persistent, Forward, 0);
        memory.Observe("track-2", Instant, Forward, 1);
        Check(memory.Expire(2) == 0);
        Check(memory.Expire(3) == 1);
        Check(memory.Expire(3) == 0);
        Check(!memory.TryGet("track-2", 3, out _));
        Check(memory.Export(10).Single().Id == "corner");
        Check(memory.Observe("cone", Temporary, Forward, 10) == Added);
        Check(memory.Snapshot(1e6).Single().Id == "corner");
    }

    private static void TemporaryMovement()
    {
        var memory = new SpatialMemory(movementMeters: 1);
        memory.Observe("cone", Temporary, Origin, 0);
        Check(memory.Observe("cone", Temporary, Right * .6f, 1) == Updated);
        Check(memory.Observe("cone", Temporary, Right, 2) == Moved);
        Check(memory.Observe("cone", Temporary, Right, 3) == Updated);
        Check(memory.TryGet("cone", 3, out var cone) && cone.Position == Right && cone.LastSeen == 3);
    }

    private static void LandmarkCorroboration()
    {
        var memory = new SpatialMemory();
        memory.Observe("corner", Persistent, Origin, 0);
        Check(memory.Observe("corner", Persistent, Right, 1) == Pending);
        Check(memory.Observe("corner", Persistent, Right, 1) == Pending);
        var confirmed = memory.Export(1).Single();
        Check(confirmed.Position == Origin && confirmed.LastSeen == 0);
        Check(memory.Observe("corner", Persistent, Right * 1.1f, 2) == Moved);
        Check(memory.Observe("corner", Persistent, Right, 3) == Updated);
        Check(memory.Snapshot(3).Single().Position == Right * 1.1f);
    }

    private static void ConflictingEvidence()
    {
        var memory = new SpatialMemory();
        memory.Observe("corner", Persistent, Origin, 0);
        Check(memory.Observe("corner", Persistent, Right, 1) == Pending);
        Check(memory.Observe("corner", Persistent, -Right, 2) == Pending);
        Check(memory.Observe("corner", Persistent, Origin, 3) == Updated);
        Check(memory.Observe("corner", Persistent, -Right, 4) == Pending);
        Check(memory.Observe("corner", Persistent, -Right, 10) == Pending);
        Check(memory.Export(10).Single().Position == Origin);
    }

    private static void BadObservations()
    {
        Reject(() => new SpatialMemory(0));
        Reject(() => new SpatialMemory(temporarySeconds: double.PositiveInfinity));
        Reject(() => new SpatialMemory(movementMeters: float.NaN));
        var memory = new SpatialMemory();
        memory.Observe("cone", Temporary, Forward, 1);
        Reject(() => memory.Expire(double.NaN));
        Reject(() => memory.Snapshot(double.PositiveInfinity));
        Reject(() => memory.Observe("cone", Temporary, Right, 0));
        Reject(() => memory.Observe("", Instant, Right, 2));
        Reject(() => memory.Observe("x", (MemoryLayer)4, Right, 2));
        Reject(() => memory.Observe("x", Instant, new Vector3(float.NaN), 2));
        Check(memory.Export(1).Single().Position == Forward);
        Reject(() => SpatialCue.From(Origin, new Vector3(float.PositiveInfinity), 0));
        Reject(() => SpatialCue.From(Origin, Origin, float.NaN));
    }

    private static void ListenerRotation()
    {
        var listener = new Vector3(5, 2, 8);
        var cone = listener + new Vector3(1, -1, 2);
        var cue = SpatialCue.From(cone, listener, 0);
        Near(cue.DistanceMeters, Math.Sqrt(6));
        Near(cue.AzimuthDegrees, 26.56505);
        Near(cue.ElevationDegrees, -24.09484);
        var turned = SpatialCue.From(cone, listener, 60);
        Near(turned.AzimuthDegrees, -33.43495);
        Near(turned.DistanceMeters, cue.DistanceMeters);
        Near(turned.ElevationDegrees, cue.ElevationDegrees);
        Near(SpatialCue.From(Forward, Origin, 450).RelativePosition.X, -1);
        Near(SpatialCue.From(Right, Origin, 90).RelativePosition.Z, 1);
        Near(SpatialCue.From(-Right, Origin, -90).AzimuthDegrees, 0);
        Near(Math.Abs(SpatialCue.From(-Forward, Origin, 0).AzimuthDegrees), 180);
    }

    private static void VerticalAndCoincident()
    {
        Near(SpatialCue.From(Vector3.UnitY, Origin, 90).ElevationDegrees, 90);
        Near(SpatialCue.From(-Vector3.UnitY, Origin, 60).ElevationDegrees, -90);
        var cue = SpatialCue.From(Right, Right, -90);
        Check(cue.DistanceMeters == 0 && cue.AzimuthDegrees == 0 && cue.ElevationDegrees == 0);
    }

    private static void ProjectCone()
    {
        var lens = new CameraProjection(640, 480, 360, 360, 320, 240);
        Check(lens.TryUnproject(500, 420, 2, out var point));
        Check(point == new Vector3(1, -1, 2));
        Check(lens.TryUnproject(320, 240, 2, out var center) && center == Forward * 2);
        Check(lens.TryUnproject(140, 60, 2, out var left) && left == new Vector3(-1, 1, 2));
        var memory = new SpatialMemory();
        memory.Observe("cone", Temporary, point, 0);
        Near(SpatialCue.From(memory.Snapshot(0).Single().Position, Origin, 60).AzimuthDegrees, -33.43495);
    }

    private static void InvalidDepth()
    {
        var lens = new CameraProjection(640, 480, 360, 360, 320, 240);
        Reject(() => new CameraProjection(640, 480, 0, 360, 320, 240));
        Check(!lens.TryUnproject(-1, 1, 2, out _));
        Check(!lens.TryUnproject(640, 1, 2, out _));
        Check(!lens.TryUnproject(1, 480, 2, out _));
        Check(!lens.TryUnproject(float.NaN, 1, 2, out _));
        Check(!lens.TryUnproject(1, 1, 0, out _));
        Check(!lens.TryUnproject(1, 1, -1, out _));
        Check(!lens.TryUnproject(1, 1, float.PositiveInfinity, out _));
        Check(!lens.TryUnproject(1, 1, float.NaN, out _));
        Check(!default(CameraProjection).TryUnproject(0, 0, 1, out _));
    }

    internal static void Near(float actual, double expected) => Check(Math.Abs(actual - expected) < .0001);

    internal static void Check(bool condition)
    {
        if (!condition) throw new InvalidOperationException("Assertion failed.");
    }

    internal static void Reject(Action action)
    {
        try { action(); }
        catch (ArgumentException) { return; }
        throw new InvalidOperationException("Expected argument rejection.");
    }
}
