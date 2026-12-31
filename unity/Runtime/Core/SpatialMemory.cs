using System;
using System.Collections.Generic;
using System.Numerics;

namespace AtlasSense
{
    // Keep serialized layer IDs stable. Their order carries no risk information.
    public enum MemoryLayer { Instant = 1, Temporary = 2, Persistent = 3 }
    public enum MemoryChange { Added, Updated, Pending, Moved }

    public readonly struct SpatialEntry
    {
        public string Id { get; }
        public MemoryLayer Layer { get; }
        public Vector3 Position { get; }
        public double LastSeen { get; }

        internal SpatialEntry(string id, MemoryLayer layer, Vector3 position, double now)
        {
            Id = id;
            Layer = layer;
            Position = position;
            LastSeen = now;
        }
    }

    /// <summary>
    /// One aligned local frame, metres and monotonic seconds. Use anonymous, short-lived
    /// track IDs for people. Only feed observations when tracking is reliable.
    /// </summary>
    public sealed class SpatialMemory
    {
        private const double ConfirmationWindow = 5;
        private readonly double instantSeconds;
        private readonly double temporarySeconds;
        private readonly float movementMeters;
        private readonly Dictionary<string, SpatialEntry> entries = new Dictionary<string, SpatialEntry>();
        private readonly Dictionary<string, SpatialEntry> candidates = new Dictionary<string, SpatialEntry>();
        private readonly List<string> expired = new List<string>();
        private double lastTime = -1;

        public SpatialMemory(double instantSeconds = 2, double temporarySeconds = 300,
                             float movementMeters = 0.75f)
        {
            if (!(instantSeconds > 0 && instantSeconds < double.PositiveInfinity))
                throw new ArgumentOutOfRangeException(nameof(instantSeconds));
            if (!(temporarySeconds > 0 && temporarySeconds < double.PositiveInfinity))
                throw new ArgumentOutOfRangeException(nameof(temporarySeconds));
            if (!(movementMeters > 0 && movementMeters < float.PositiveInfinity))
                throw new ArgumentOutOfRangeException(nameof(movementMeters));

            this.instantSeconds = instantSeconds;
            this.temporarySeconds = temporarySeconds;
            this.movementMeters = movementMeters;
        }

        /// <summary>
        /// A persistent landmark must shift in two agreeing samples with distinct timestamps.
        /// Pending observations never overwrite or refresh the last confirmed position.
        /// </summary>
        public MemoryChange Observe(string id, MemoryLayer layer, Vector3 position, double now)
        {
            if (string.IsNullOrWhiteSpace(id))
                throw new ArgumentException("A track ID is required.", nameof(id));
            if (layer != MemoryLayer.Instant && layer != MemoryLayer.Temporary && layer != MemoryLayer.Persistent)
                throw new ArgumentOutOfRangeException(nameof(layer));
            SpatialCue.ValidatePosition(position, nameof(position));
            Expire(now);

            var sample = new SpatialEntry(id, layer, position, now);
            if (!entries.TryGetValue(id, out var previous))
            {
                entries.Add(id, sample);
                return MemoryChange.Added;
            }

            if (previous.Layer != layer)
                throw new ArgumentException("Use a distinct track ID for each layer.", nameof(id));

            if (layer == MemoryLayer.Instant)
            {
                entries[id] = sample;
                return MemoryChange.Updated;
            }

            // Maintain a stable reference so successive small offsets cannot hide a large shift.
            if (Vector3.Distance(previous.Position, position) < movementMeters)
            {
                candidates.Remove(id);
                entries[id] = new SpatialEntry(id, layer, previous.Position, now);
                return MemoryChange.Updated;
            }

            if (layer == MemoryLayer.Persistent &&
                (!candidates.TryGetValue(id, out var candidate) ||
                 now <= candidate.LastSeen || now - candidate.LastSeen > ConfirmationWindow ||
                 Vector3.Distance(candidate.Position, position) > movementMeters * 0.5f))
            {
                candidates[id] = sample;
                return MemoryChange.Pending;
            }

            candidates.Remove(id);
            entries[id] = sample;
            return MemoryChange.Moved;
        }

        /// <summary>Silence expires tracks; it is never evidence that a landmark disappeared.</summary>
        public int Expire(double now)
        {
            if (!(now >= 0 && now >= lastTime && now < double.PositiveInfinity))
                throw new ArgumentOutOfRangeException(nameof(now), "Use nondecreasing seconds.");
            if (now == lastTime) return 0;

            lastTime = now;
            foreach (var entry in entries.Values)
            {
                double age = now - entry.LastSeen;
                if ((entry.Layer == MemoryLayer.Instant && age >= instantSeconds) ||
                    (entry.Layer == MemoryLayer.Temporary && age >= temporarySeconds))
                    expired.Add(entry.Id);
            }

            int count = expired.Count;
            foreach (string id in expired) entries.Remove(id);
            expired.Clear();
            return count;
        }

        public bool TryGet(string id, double now, out SpatialEntry entry)
        {
            Expire(now);
            return entries.TryGetValue(id, out entry);
        }

        /// <summary>Includes ephemeral tracks, for live rendering only.</summary>
        public SpatialEntry[] Snapshot(double now) => Copy(now, true);

        /// <summary>Confirmed non-instant entries only. Coordinates still belong to the local frame.</summary>
        public SpatialEntry[] Export(double now) => Copy(now, false);

        private SpatialEntry[] Copy(double now, bool includeInstant)
        {
            Expire(now);
            var result = new List<SpatialEntry>(entries.Count);
            foreach (var entry in entries.Values)
                if (includeInstant || entry.Layer != MemoryLayer.Instant)
                    result.Add(entry);
            return result.ToArray();
        }
    }
}
