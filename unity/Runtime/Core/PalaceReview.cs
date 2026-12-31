using System;
using System.Collections.Generic;
using System.Numerics;

namespace AtlasSense
{
    public enum PalaceChange { TemporaryAppeared, TemporaryMoved, LandmarkMoved }

    public readonly struct PalaceDifference
    {
        public PalaceChange Kind { get; }
        public string LocusId { get; }
        public string TrackId { get; }
        public Vector3 Position { get; }
        public Vector3? PreviousPosition { get; }

        internal PalaceDifference(PalaceChange kind, string locusId, SpatialEntry entry, Vector3? previous)
        {
            Kind = kind;
            LocusId = locusId;
            TrackId = entry.Id;
            Position = entry.Position;
            PreviousPosition = previous;
        }
    }

    /// <summary>
    /// Compare confirmed observations from a single continuously tracked local map.
    /// Use stable, non-recycled track IDs. Recreate after a reset or a route edit.
    /// A frame ID guards against mixing sessions but cannot establish registration.
    /// </summary>
    public sealed class PalaceReview
    {
        private readonly string frame;
        private readonly double capturedAt, maxAge;
        private readonly float radius, threshold;
        private readonly Dictionary<string, SpatialEntry> baseline = new Dictionary<string, SpatialEntry>();
        private readonly List<SpatialEntry> anchors = new List<SpatialEntry>();

        public PalaceReview(MemoryPalace palace, string frameId, SpatialEntry[] reference, double now,
            float radiusMeters = 2f, double maxAgeSeconds = 2, float movementMeters = 0.75f)
        {
            if (palace == null) throw new ArgumentNullException(nameof(palace));
            if (frameId != palace.FrameId) throw new ArgumentException("Different coordinate frame.", nameof(frameId));
            if (reference == null) throw new ArgumentNullException(nameof(reference));
            if (!(now >= 0 && now < double.PositiveInfinity)) throw new ArgumentOutOfRangeException(nameof(now));
            if (!(radiusMeters > 0 && radiusMeters < float.PositiveInfinity))
                throw new ArgumentOutOfRangeException(nameof(radiusMeters));
            if (!(maxAgeSeconds > 0 && maxAgeSeconds < double.PositiveInfinity))
                throw new ArgumentOutOfRangeException(nameof(maxAgeSeconds));
            if (!(movementMeters > 0 && movementMeters < float.PositiveInfinity))
                throw new ArgumentOutOfRangeException(nameof(movementMeters));

            frame = frameId;
            capturedAt = now;
            radius = radiusMeters;
            maxAge = maxAgeSeconds;
            threshold = movementMeters;
            foreach (var entry in reference)
                if (Fresh(entry, now)) baseline.Add(entry.Id, entry);

            // Retain only stops actually observed in the reference. Ties follow route order.
            foreach (var locus in palace.Recall())
                if (baseline.TryGetValue(locus.Id, out var entry) && entry.Layer == MemoryLayer.Persistent)
                    anchors.Add(entry);
            if (anchors.Count == 0)
                throw new ArgumentException("Observe at least one saved landmark before starting a review.", nameof(reference));
        }

        private bool Fresh(SpatialEntry entry, double now) =>
            (entry.Layer == MemoryLayer.Persistent || entry.Layer == MemoryLayer.Temporary) &&
            entry.LastSeen <= now && now - entry.LastSeen < maxAge;

        /// <summary>
        /// A false result means insufficient comparable data. An empty result never asserts
        /// safe passage. Missing observations cannot establish removal. Repeated comparisons
        /// report differences against the same snapshot without updating the user's route.
        /// </summary>
        public bool TryCompare(string frameId, SpatialEntry[] current, double now, out PalaceDifference[] changes)
        {
            changes = Array.Empty<PalaceDifference>();
            if (frameId != frame || current == null || !(now > capturedAt && now < double.PositiveInfinity))
                return false;

            var results = new List<PalaceDifference>();
            var seen = new HashSet<string>();
            foreach (var entry in current)
            {
                if (!Fresh(entry, now) || entry.LastSeen <= capturedAt) continue;
                if (!seen.Add(entry.Id)) return false;
                bool known = baseline.TryGetValue(entry.Id, out var old);
                if (known && old.Layer != entry.Layer) return false;
                if (known && Vector3.Distance(old.Position, entry.Position) < threshold) continue;

                if (entry.Layer == MemoryLayer.Persistent)
                {
                    if (known && anchors.Exists(anchor => anchor.Id == entry.Id))
                        results.Add(new PalaceDifference(PalaceChange.LandmarkMoved, entry.Id, entry, old.Position));
                    continue;
                }

                // Associate each observation with one reference location, never several.
                string nearest = null;
                float best = radius;
                foreach (var anchor in anchors)
                {
                    float distance = Vector3.Distance(entry.Position, anchor.Position);
                    if (distance > best || (nearest != null && distance == best)) continue;
                    nearest = anchor.Id;
                    best = distance;
                }
                if (nearest != null)
                    results.Add(new PalaceDifference(
                        known ? PalaceChange.TemporaryMoved : PalaceChange.TemporaryAppeared,
                        nearest, entry, known ? old.Position : (Vector3?)null));
            }
            changes = results.ToArray();
            return seen.Count != 0;
        }
    }
}
