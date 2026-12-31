using System;
using System.Linq;
using System.Numerics;
using AtlasSense;
using static AtlasSense.MemoryLayer;
using static CoreTests;

internal static class PalaceReviewTests
{
    public static readonly Action[] Cases =
    {
        NearbyObjects, ClosestStop, ConfirmedLandmarkOnly, NoRemovalOrPeople,
        StaleOrUnaligned, FixedReference, InvalidReview
    };

    private const string Frame = "square";
    private static readonly Vector3 Gate = new Vector3(5, 1, 2);

    private static (SpatialMemory, MemoryPalace) Setup()
    {
        var map = new SpatialMemory();
        var palace = new MemoryPalace("Square", Frame);
        map.Observe("gate", Persistent, Gate, 0);
        palace.Add(Frame, map.Export(0).Single(), "Gate");
        return (map, palace);
    }

    private static void NearbyObjects()
    {
        var (map, palace) = Setup();
        map.Observe("cone", Temporary, Gate + Vector3.UnitX, 0);
        map.Observe("box", Temporary, Gate, 0);
        var review = new PalaceReview(palace, Frame, map.Snapshot(0), 0);
        map.Observe("cone", Temporary, Gate + 1.75f * Vector3.UnitX, 1);
        map.Observe("box", Temporary, Gate + 0.1f * Vector3.UnitX, 1);
        map.Observe("barrier", Temporary, Gate + 2 * Vector3.UnitZ, 1);
        map.Observe("next-floor", Temporary, Gate + 3 * Vector3.UnitY, 1);
        Check(review.TryCompare(Frame, map.Snapshot(1), 1, out var diffs));
        Check(diffs.Length == 2 && diffs.All(d => d.LocusId == "gate"));
        var moved = diffs.Single(d => d.Kind == PalaceChange.TemporaryMoved);
        Check(moved.TrackId == "cone" && moved.PreviousPosition == Gate + Vector3.UnitX &&
              moved.Position == Gate + 1.75f * Vector3.UnitX);
        var added = diffs.Single(d => d.Kind == PalaceChange.TemporaryAppeared);
        Check(added.TrackId == "barrier" && added.PreviousPosition == null);
    }

    private static void ClosestStop()
    {
        var (map, palace) = Setup();
        map.Observe("door", Persistent, Gate + 2 * Vector3.UnitX, 0);
        Check(map.TryGet("door", 0, out var door));
        palace.Add(Frame, door, "Door");
        var review = new PalaceReview(palace, Frame, map.Export(0), 0);
        map.Observe("near", Temporary, Gate + 1.6f * Vector3.UnitX, 1);
        map.Observe("tied", Temporary, Gate + Vector3.UnitX, 1);
        Check(review.TryCompare(Frame, map.Export(1), 1, out var diffs));
        Check(diffs.Length == 2 && diffs.Single(d => d.TrackId == "near").LocusId == "door");
        Check(diffs.Single(d => d.TrackId == "tied").LocusId == "gate");
    }

    private static void ConfirmedLandmarkOnly()
    {
        var (map, palace) = Setup();
        map.Observe("other", Persistent, Gate, 0);
        var review = new PalaceReview(palace, Frame, map.Export(0), 0);
        var shifted = Gate + 3 * Vector3.UnitX;
        map.Observe("gate", Persistent, shifted, 1);
        map.Observe("other", Persistent, shifted, 1);
        Check(!review.TryCompare(Frame, map.Export(1), 1, out var waiting) && waiting.Length == 0);
        map.Observe("gate", Persistent, shifted, 2);
        map.Observe("other", Persistent, shifted, 2);
        Check(review.TryCompare(Frame, map.Export(2), 2, out var changes));
        var result = changes.Single();
        Check(result.Kind == PalaceChange.LandmarkMoved && result.LocusId == "gate" &&
              result.PreviousPosition == Gate && result.Position == shifted);
        Check(palace.Recall().Single().Position == Gate);
    }

    private static void NoRemovalOrPeople()
    {
        var (map, palace) = Setup();
        map.Observe("person", Instant, Gate, 0);
        map.Observe("bin", Temporary, Gate, 0);
        var review = new PalaceReview(palace, Frame, map.Snapshot(0), 0);
        map.Observe("other-person", Instant, Gate, 301);
        map.Observe("gate", Persistent, Gate, 301);
        Check(review.TryCompare(Frame, map.Snapshot(301), 301, out var diffs) && diffs.Length == 0);
        Check(!review.TryCompare(Frame, Array.Empty<SpatialEntry>(), 301, out var absent) && absent.Length == 0);
    }

    private static void StaleOrUnaligned()
    {
        var (map, palace) = Setup();
        var review = new PalaceReview(palace, Frame, map.Export(0), 0);
        map.Observe("bin", Temporary, Gate, 1);
        var next = map.Export(1);
        Check(!review.TryCompare("different", next, 1, out var wrong) && wrong.Length == 0);
        Check(!review.TryCompare(Frame, next, 3, out var stale) && stale.Length == 0);
        Check(!review.TryCompare(Frame, next, 0.5, out var future) && future.Length == 0);
        Check(!review.TryCompare(Frame, next, double.NaN, out _));
        Check(!review.TryCompare(Frame, next, 0, out _));
        Check(!review.TryCompare(Frame, next.Concat(next).ToArray(), 1, out _));
    }

    private static void FixedReference()
    {
        var (map, palace) = Setup();
        var first = map.Export(0);
        var review = new PalaceReview(palace, Frame, first, 0);
        first[0] = default;
        palace.RemoveAt(0);
        map.Observe("new", Temporary, Gate, 1);
        var current = map.Snapshot(1);
        Check(review.TryCompare(Frame, current, 1, out var diffs));
        diffs[0] = default;
        Check(review.TryCompare(Frame, current, 1, out var repeated));
        Check(repeated.Single().LocusId == "gate" && repeated.Single().TrackId == "new");
    }

    private static void InvalidReview()
    {
        var (map, palace) = Setup();
        var first = map.Export(0);
        Reject(() => new PalaceReview(palace, Frame, null, 0));
        Reject(() => new PalaceReview(palace, "mismatch", first, 0));
        Reject(() => new PalaceReview(palace, Frame, first, 2));
        Reject(() => new PalaceReview(palace, Frame, first, 0, radiusMeters: 0));
        Reject(() => new PalaceReview(palace, Frame, first, 0, maxAgeSeconds: double.NaN));
        Reject(() => new PalaceReview(palace, Frame, first, 0, movementMeters: float.PositiveInfinity));
    }
}
