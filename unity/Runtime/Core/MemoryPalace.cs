using System;
using System.Collections.Generic;
using System.Numerics;

namespace AtlasSense
{
    /// <summary>A user-selected, frozen reference point for offline rehearsal.</summary>
    public readonly struct PalaceLocus
    {
        public string Id { get; }
        public string Label { get; }
        public string Memo { get; }
        public Vector3 Position { get; }

        internal PalaceLocus(string id, string label, string memo, Vector3 position)
        {
            Id = id;
            Label = label;
            Memo = memo;
            Position = position;
        }
    }

    /// <summary>
    /// A single ordered route in one local coordinate frame. No automatic collection or disk I/O.
    /// A frame ID prevents accidental mixing of sessions. It does not establish a live pose.
    /// </summary>
    public sealed class MemoryPalace
    {
        private const int FormatVersion = 1;
        private readonly List<PalaceLocus> loci = new List<PalaceLocus>();
        private readonly HashSet<string> ids = new HashSet<string>(StringComparer.Ordinal);

        public string Name { get; }
        public string FrameId { get; }
        public int Count => loci.Count;

        public MemoryPalace(string name, string frameId)
        {
            Name = Required(name, nameof(name));
            FrameId = Required(frameId, nameof(frameId));
        }

        /// <summary>
        /// Call only on explicit user selection. Pass the source frame and the confirmed entry
        /// from SpatialMemory.TryGet. Subsequent observations cannot change a saved point.
        /// </summary>
        public void Add(string frameId, SpatialEntry landmark, string label, string memo = "")
        {
            Append(frameId, landmark.Id, landmark.Layer, landmark.Position, label, memo);
        }

        private void Append(string frameId, string id, MemoryLayer layer, Vector3 position,
                            string label, string memo)
        {
            if (frameId != FrameId) throw new ArgumentException("Landmark belongs to another frame.", nameof(frameId));
            if (layer != MemoryLayer.Persistent)
                throw new ArgumentException("A palace accepts only persistent landmarks.", nameof(layer));
            Required(id, nameof(id));
            Required(label, nameof(label));
            if (memo == null) throw new ArgumentNullException(nameof(memo));
            SpatialCue.ValidatePosition(position, nameof(position));
            if (!ids.Add(id)) throw new ArgumentException("Duplicate landmark ID.", nameof(id));
            loci.Add(new PalaceLocus(id, label, memo, position));
        }

        /// <summary>Both indices are zero-based in saved order. The destination is the final index.</summary>
        public void Move(int from, int to)
        {
            if (to < 0 || to >= Count) throw new ArgumentOutOfRangeException(nameof(to));
            var locus = loci[from];
            loci.RemoveAt(from);
            loci.Insert(to, locus);
        }

        public void RemoveAt(int index)
        {
            ids.Remove(loci[index].Id);
            loci.RemoveAt(index);
        }

        public PalaceLocus[] Recall(bool reverse = false)
        {
            var copy = loci.ToArray();
            if (reverse) Array.Reverse(copy);
            return copy;
        }

        /// <summary>
        /// Straight-line displacement from one saved index to another, not a walkable path.
        /// Zero yaw faces local +Z. Positive yaw turns right, also during reverse rehearsal.
        /// </summary>
        public SpatialCue RelativeTo(int from, int to, float yawDegrees = 0) =>
            SpatialCue.From(loci[to].Position, loci[from].Position, yawDegrees);

        /// <summary>Returns a detached DTO suitable for UnityEngine.JsonUtility.ToJson.</summary>
        public PalaceData Export()
        {
            var data = new PalaceData
            {
                version = FormatVersion, name = Name, frameId = FrameId, loci = new PalaceLocusData[Count]
            };
            for (int i = 0; i < Count; i++)
            {
                var point = loci[i];
                data.loci[i] = new PalaceLocusData
                {
                    id = point.Id, frameId = FrameId, layer = MemoryLayer.Persistent,
                    label = point.Label, memo = point.Memo,
                    xyz = new[] { point.Position.X, point.Position.Y, point.Position.Z }
                };
            }
            return data;
        }

        /// <summary>
        /// Restore an offline copy or reject the entire document. Supplying an expected frame
        /// only checks the identifier. It cannot verify real-world alignment.
        /// </summary>
        public static MemoryPalace Import(PalaceData data, string expectedFrameId = null)
        {
            if (data == null) throw new ArgumentNullException(nameof(data));
            if (data.version != FormatVersion || data.loci == null)
                throw new ArgumentException("Unsupported or incomplete palace.", nameof(data));
            if (expectedFrameId != null && data.frameId != expectedFrameId)
                throw new ArgumentException("Unexpected palace frame.", nameof(data));

            var palace = new MemoryPalace(data.name, data.frameId);
            foreach (var point in data.loci)
            {
                if (point == null || point.xyz == null || point.xyz.Length != 3)
                    throw new ArgumentException("Expected XYZ coordinates for every landmark.", nameof(data));
                var position = new Vector3(point.xyz[0], point.xyz[1], point.xyz[2]);
                palace.Append(point.frameId, point.id, point.layer, position, point.label, point.memo);
            }
            return palace;
        }

        private static string Required(string value, string name)
        {
            if (string.IsNullOrWhiteSpace(value)) throw new ArgumentException("Value is required.", name);
            return value;
        }
    }

    // Unity JsonUtility serializes public fields. The array preserves order and detects missing axes.
    [Serializable]
    public sealed class PalaceData
    {
        public int version;
        public string name, frameId;
        public PalaceLocusData[] loci;
    }

    [Serializable]
    public sealed class PalaceLocusData
    {
        public string id, frameId, label, memo;
        public MemoryLayer layer;
        public float[] xyz;
    }
}
