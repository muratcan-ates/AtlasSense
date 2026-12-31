using UnityEngine;
using Point = System.Numerics.Vector3;

namespace AtlasSense
{
    /// <summary>
    /// One local frame per session. A tracking loss invalidates all pending observations.
    /// Keep all timestamps in capture order on the Time.unscaledTimeAsDouble clock.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class SpatialScene : MonoBehaviour
    {
        private SpatialMemory memory = new SpatialMemory();
        public string FrameId { get; private set; } = System.Guid.NewGuid().ToString("N");
        public event System.Action<SpatialEntry, MemoryChange> Observation;
        public event System.Action FrameReset;
        private double lastCapture = -1;
        private double resetTime = -1;
        private readonly System.Collections.Generic.HashSet<string> currentFrameIds =
            new System.Collections.Generic.HashSet<string>();
        private double nextCleanup;

        public void ResetFrame()
        {
            FrameId = System.Guid.NewGuid().ToString("N");
            memory = new SpatialMemory();
            lastCapture = -1;
            resetTime = Time.unscaledTimeAsDouble;
            currentFrameIds.Clear();
            nextCleanup = 0;
            FrameReset?.Invoke();
        }

        private void OnDisable() => ResetFrame();
        private void OnApplicationPause(bool paused) { if (paused) ResetFrame(); }

        private void Update()
        {
            double now = Time.unscaledTimeAsDouble;
            if (now < nextCleanup) return;
            memory.Expire(now);
            nextCleanup = now + 0.25;
        }

        // Discard stale inference results. A new tracking frame needs a new local map.
        // Return null for rejected data. Do not treat the absence of a detection as a clear path.
        public MemoryChange? ObservePixel(string id, MemoryLayer layer, CameraProjection projection,
            Vector2 pixel, float axialDepthMeters, Pose cameraAtCapture, double capturedAt, bool trackingValid)
        {
            if (!trackingValid)
            {
                ResetFrame();
                return null;
            }
            double now = Time.unscaledTimeAsDouble;
            if (!isActiveAndEnabled || string.IsNullOrWhiteSpace(id) ||
                (layer != MemoryLayer.Instant && layer != MemoryLayer.Temporary && layer != MemoryLayer.Persistent) ||
                capturedAt <= resetTime || capturedAt < lastCapture || now - capturedAt > 0.5 ||
                !(capturedAt >= 0 && capturedAt <= now) ||
                !projection.TryUnproject(pixel.x, pixel.y, axialDepthMeters, out Point local))
                return null;
            Quaternion q = cameraAtCapture.rotation;
            if (!(Mathf.Abs(Quaternion.Dot(q, q) - 1f) < 0.001f)) return null;
            var world = cameraAtCapture.position + q * new Vector3(local.X, local.Y, local.Z);
            if (float.IsNaN(world.sqrMagnitude) || float.IsInfinity(world.sqrMagnitude)) return null;
            if (memory.TryGet(id, now, out var prior) && prior.Layer != layer) return null;
            if (capturedAt != lastCapture) currentFrameIds.Clear();
            if (!currentFrameIds.Add(id)) return null;
            var result = memory.Observe(id, layer, new Point(world.x, world.y, world.z), now);
            lastCapture = capturedAt;
            if (result != MemoryChange.Pending && memory.TryGet(id, now, out var entry))
                Observation?.Invoke(entry, result);
            return result;
        }

        public SpatialEntry[] Snapshot() => memory.Snapshot(Time.unscaledTimeAsDouble);

        public bool TryRemember(MemoryPalace palace, string id, string label, string memo)
        {
            if (palace == null || string.IsNullOrWhiteSpace(id) || palace.FrameId != FrameId ||
                !memory.TryGet(id, Time.unscaledTimeAsDouble, out var entry) ||
                entry.Layer != MemoryLayer.Persistent) return false;
            try { palace.Add(FrameId, entry, label, memo); return true; }
            catch (System.ArgumentException) { return false; }
        }
    }
}
