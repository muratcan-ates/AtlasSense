using System;
using System.Collections.Generic;
using System.Numerics;

namespace AtlasSense
{
    /// <summary>
    /// Sparse surface samples in one continuously tracked metric frame. A voxel is
    /// drawn only after two distinct depth captures. Even confirmed samples can
    /// belong to moving objects. Neither occupancy nor free space is guaranteed.
    /// Use on the main thread. Clear on tracking loss, session change and pause.
    /// </summary>
    public sealed class SurfaceMap
    {
        public const int DefaultCapacity = 4096;
        public const float VoxelMeters = 0.125f;
        public const double MaxAgeSeconds = 2;

        private struct Cell
        {
            internal (int, int, int) Key;
            internal Vector3 Position;
            internal int Hits;
            internal double LastSeen;
        }

        // Most recent first. Recycle nodes on expiry/eviction to bound memory and
        // avoid allocating per depth sample as the camera explores new surfaces.
        private readonly Dictionary<(int, int, int), LinkedListNode<Cell>> index;
        private readonly LinkedList<Cell> recent = new LinkedList<Cell>();
        private readonly LinkedList<Cell> free = new LinkedList<Cell>();
        private string frame;
        private double clock = -1, lastCapture = -1;

        public SurfaceMap() : this(DefaultCapacity) { }

        public SurfaceMap(int capacity)
        {
            if (capacity < 1 || capacity > 65536) throw new ArgumentOutOfRangeException(nameof(capacity));
            index = new Dictionary<(int, int, int), LinkedListNode<Cell>>(capacity);
            for (int i = 0; i < capacity; i++) free.AddLast(default(Cell));
        }

        public void Clear()
        {
            while (recent.Last != null) ReleaseOldest();
            frame = null;
            clock = lastCapture = -1;
        }

        private void ReleaseOldest()
        {
            var node = recent.Last;
            recent.RemoveLast();
            index.Remove(node.Value.Key);
            node.Value = default;
            free.AddFirst(node);
        }

        private void Expire(double now)
        {
            clock = now;
            while (recent.Last != null && now - recent.Last.Value.LastSeen >= MaxAgeSeconds)
                ReleaseOldest();
        }

        // Centring voxels on integer multiples keeps axis-aligned surfaces at
        // common distances away from boundaries despite floating-point pose noise.
        private static int Bin(float value) => (int)Math.Round(value / VoxelMeters);

        /// <summary>
        /// Submit one batch per unique depth image with the sensor pose for that
        /// image. Local XYZ is in metres, +X right, +Y up, +Z forward. Use a single
        /// monotonic clock in seconds for submissions and reads. Bad individual
        /// samples are skipped. Returns false if the entire batch is rejected.
        /// </summary>
        public bool Integrate(string frameId, double capturedAt, Vector3 sensorPosition,
            Quaternion sensorRotation, IReadOnlyList<Vector3> localSamples)
        {
            if (string.IsNullOrWhiteSpace(frameId) || (frame != null && frame != frameId) ||
                !(capturedAt >= 0 && capturedAt >= clock && capturedAt > lastCapture && capturedAt < double.PositiveInfinity) ||
                !(sensorPosition.LengthSquared() <= 10000f * 10000f) ||
                !(Math.Abs(sensorRotation.LengthSquared() - 1) < 0.001f) || localSamples == null)
                return false;

            var rotation = Quaternion.Normalize(sensorRotation);
            bool accepted = false;
            for (int i = 0; i < localSamples.Count; i++)
            {
                var p = localSamples[i];
                // DepthPlane supplies axial depth. Reject impossible lateral
                // extents as well, bounding the integer grid even for corrupt input.
                if (!(p.Z >= 0.3f && p.Z <= 5 && Math.Abs(p.X) <= 10 && Math.Abs(p.Y) <= 10)) continue;
                var world = sensorPosition + Vector3.Transform(p, rotation);
                if (!accepted)
                {
                    Expire(capturedAt);
                    frame = frameId;
                    lastCapture = capturedAt;
                    accepted = true;
                }

                var key = (Bin(world.X), Bin(world.Y), Bin(world.Z));
                if (index.TryGetValue(key, out var node))
                {
                    var cell = node.Value;
                    // Nearby pixels in a single image are correlated evidence.
                    if (cell.LastSeen == capturedAt) continue;
                    cell.Hits = Math.Min(8, cell.Hits + 1);
                    cell.Position += (world - cell.Position) / cell.Hits;
                    cell.LastSeen = capturedAt;
                    node.Value = cell;
                    recent.Remove(node);
                }
                else
                {
                    if (free.Count == 0)
                    {
                        // Never evict an observation from the same capture.
                        if (recent.Last.Value.LastSeen == capturedAt) continue;
                        ReleaseOldest();
                    }
                    node = free.First;
                    free.RemoveFirst();
                    node.Value = new Cell { Key = key, Position = world, Hits = 1, LastSeen = capturedAt };
                    index.Add(key, node);
                }
                recent.AddFirst(node);
            }
            return accepted;
        }

        /// <summary>
        /// Writes recent confirmed world coordinates, newest first. Only the
        /// returned prefix is valid. A mismatched frame or stale clock returns 0.
        /// </summary>
        public int CopyVisible(string frameId, double now, Vector3[] destination)
        {
            if (frame == null || frameId != frame || !(now >= clock && now < double.PositiveInfinity) ||
                destination == null) return 0;
            Expire(now);
            int count = 0;
            for (var node = recent.First; node != null && count < destination.Length; node = node.Next)
                if (node.Value.Hits >= 2) destination[count++] = node.Value.Position;
            return count;
        }
    }
}
