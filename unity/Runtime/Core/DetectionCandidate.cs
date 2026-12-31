using System.Collections.Generic;

namespace AtlasSense
{
    public enum DetectionKind { Instant, Temporary, LandmarkCandidate }

    /// <summary>
    /// A detector suggestion for this observation. No confidence score can
    /// authorize a persistent track. Confirmation requires a separate user action.
    /// </summary>
    public readonly struct DetectionCandidate
    {
        public const float MinimumScore = 0.6f;
        private static readonly HashSet<string> Animals = new HashSet<string>
        {
            "bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe",
            "kuş", "kedi", "köpek", "at", "koyun", "inek", "fil", "ayı", "zürafa"
        };

        // The detector can suggest these classes even when their physical
        // permanence is uncertain (e.g. a portable bench or sign).
        private static readonly HashSet<string> Candidates = new HashSet<string>
        {
            "traffic light", "fire hydrant", "hydrant", "stop sign", "parking meter", "bench",
            "storefront", "mağaza cephesi", "building", "building entrance", "entrance", "door", "gate", "corner", "building corner",
            "metro entrance", "subway entrance", "wall", "stairs", "staircase", "ramp", "bridge",
            "trafik ışığı", "yangın musluğu", "dur levhası", "parkmetre", "bank", "bina", "bina girişi",
            "giriş", "kapı", "bina köşesi", "metro girişi", "duvar", "merdiven", "rampa", "köprü"
        };

        public DetectionKind Kind { get; }
        public MemoryLayer StorageLayer => Kind == DetectionKind.Instant ? MemoryLayer.Instant : MemoryLayer.Temporary;

        private DetectionCandidate(DetectionKind kind) => Kind = kind;

        public static bool TryCreate(string label, float score, out DetectionCandidate candidate, bool isMoving = false)
        {
            candidate = default;
            if (!(score >= MinimumScore && score <= 1f) || string.IsNullOrWhiteSpace(label) || label.Length > 64)
                return false;

            string key = label.Trim().Replace('İ', 'i').ToLowerInvariant().Replace('_', ' ').Replace('-', ' ');
            if (key == "n/a") return false;
            bool instant = Animals.Contains(key) || DetectionClassifier.Classify(key, isMoving) == MemoryLayer.Instant;
            candidate = new DetectionCandidate(instant ? DetectionKind.Instant :
                !isMoving && Candidates.Contains(key) ? DetectionKind.LandmarkCandidate : DetectionKind.Temporary);
            return true;
        }
    }
}
