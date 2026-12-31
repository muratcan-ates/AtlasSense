using System;
using System.Collections.Generic;

namespace AtlasSense
{
    /// <summary>
    /// Retention policy for detector class labels, not a detector or obstacle risk estimate.
    /// Choose a layer when starting a track. Assign a new ID if a track changes layer.
    /// </summary>
    public static class DetectionClassifier
    {
        private static readonly HashSet<string> People = new HashSet<string>
        {
            "person", "people", "human", "pedestrian", "child", "cyclist",
            "insan", "kisi", "yaya", "cocuk", "bisikletli"
        };

        private static readonly HashSet<string> MovableFixtures = new HashSet<string>
        {
            "cone", "traffic cone", "safety cone", "road cone", "construction cone",
            "bin", "trash bin", "garbage bin", "waste bin", "trash can", "dumpster",
            "koni", "trafik konisi", "duba", "trafik dubasi", "cop kutusu", "cop konteyneri"
        };

        private static readonly HashSet<string> Landmarks = new HashSet<string>
        {
            "storefront", "magaza cephesi", "building", "building corner", "building entrance", "entrance", "gate", "door",
            "metro entrance", "subway entrance", "wall", "stairs", "staircase", "ramp", "bridge",
            "bina", "bina kosesi", "bina girisi", "giris", "kapi", "metro girisi",
            "duvar", "merdiven", "rampa", "kopru"
        };

        /// <summary>Confirmation must come from a person, never a confidence score.</summary>
        public static MemoryLayer Classify(string label, bool isMoving = false, bool confirmedLandmark = false)
        {
            if (string.IsNullOrWhiteSpace(label)) throw new ArgumentException("A detector class is required.", nameof(label));
            string key = label.Trim().ToLowerInvariant().Replace('İ', 'i').Replace('ı', 'i')
                .Replace('ç', 'c').Replace('ğ', 'g').Replace('ö', 'o').Replace('ş', 's')
                .Replace('ü', 'u').Replace('_', ' ').Replace('-', ' ');

            if (People.Contains(key)) return MemoryLayer.Instant;
            if (MovableFixtures.Contains(key)) return MemoryLayer.Temporary;
            if (isMoving) return MemoryLayer.Instant;
            if (confirmedLandmark && Landmarks.Contains(key)) return MemoryLayer.Persistent;
            return MemoryLayer.Temporary;
        }
    }
}
