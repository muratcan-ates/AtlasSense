using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;
using Point = System.Numerics.Vector3;
using Rotation = System.Numerics.Quaternion;

namespace AtlasSense
{
    /// <summary>
    /// Attach to the tracked world camera in an unscaled XR Origin. Enable Environment
    /// Depth on its occlusion manager. Requires registered, uncropped depth and RGB
    /// images with matching field of view, raw sensor orientation and clock.
    /// </summary>
    [DisallowMultipleComponent]
    [RequireComponent(typeof(ARCameraManager), typeof(AROcclusionManager), typeof(SpatialScene))]
    public sealed class ARDepthMapper : MonoBehaviour
    {
        private const double MaxSkewSeconds = 0.020;
        private const double MaxAgeSeconds = 0.5;
        private readonly Frame[] frames = new Frame[8];
        [SerializeField] private ARSession session = null;
        private ARCameraManager cameraManager;
        private AROcclusionManager occlusion;
        private SpatialScene scene;
        private int next;
        private long newestNs, lastObservedNs;
        private double newestDepthTime;
        private const int GridColumns = 20, GridRows = 15;
        private List<Point> surfaceSamples;

        /// <summary>
        /// Timestamp of the paired camera frame, in provider nanoseconds. Use this
        /// token only with detections from that same camera image. For a CPU detector,
        /// compare its XRCpuImage.timestamp in seconds against timestampNs * 1e-9.
        /// </summary>
        public event Action<long> FrameReady;

        private sealed class Frame
        {
            internal long TimestampNs;
            internal double CapturedAt;
            internal CameraProjection Projection;
            internal Vector2Int Resolution;
            internal Vector2 OpticalAxis;
            internal Pose SensorPose;
            internal DepthPlane Depth;
            internal byte[] DepthBytes, ConfidenceBytes;
            internal readonly HashSet<string> Observed = new HashSet<string>();

            // Expiry removes the image and pose while retaining the buffers for
            // the next turn of the ring. A zero timestamp marks an empty slot.
            internal void Invalidate()
            {
                TimestampNs = 0;
                CapturedAt = 0;
                Projection = default;
                Resolution = default;
                OpticalAxis = default;
                SensorPose = default;
                Depth = default;
                Observed.Clear();
                if (DepthBytes != null) Array.Clear(DepthBytes, 0, DepthBytes.Length);
                if (ConfidenceBytes != null) Array.Clear(ConfidenceBytes, 0, ConfidenceBytes.Length);
            }
        }

        private void OnEnable()
        {
            if (session == null) session = UnityEngine.Object.FindFirstObjectByType<ARSession>();
            cameraManager = GetComponent<ARCameraManager>();
            occlusion = GetComponent<AROcclusionManager>();
            scene = GetComponent<SpatialScene>();
            scene.FrameReset += ClearFrames;
            ARSession.stateChanged += OnStateChanged;
            cameraManager.frameReceived += Capture;
        }

        private void OnDisable()
        {
            ARSession.stateChanged -= OnStateChanged;
            if (cameraManager != null) cameraManager.frameReceived -= Capture;
            if (scene != null)
            {
                scene.FrameReset -= ClearFrames;
                if (newestNs != 0) scene.ResetFrame();
            }
            ClearFrames();
        }

        private void ClearFrames()
        {
            foreach (var frame in frames)
                if (frame != null && frame.TimestampNs != 0) frame.Invalidate();
            Array.Clear(frames, 0, frames.Length);
            next = 0;
            newestNs = lastObservedNs = 0;
            newestDepthTime = 0;
            surfaceSamples = null;
        }

        private void OnStateChanged(ARSessionStateChangedEventArgs args)
        {
            if (args.state != ARSessionState.SessionTracking && newestNs != 0) scene.ResetFrame();
        }

        private bool Tracking => ARSession.state == ARSessionState.SessionTracking &&
            session != null && session.isActiveAndEnabled &&
            session.currentTrackingMode == UnityEngine.XR.ARFoundation.TrackingMode.PositionAndRotation &&
            cameraManager.isActiveAndEnabled && cameraManager.currentFacingDirection == CameraFacingDirection.World &&
            (transform.lossyScale - Vector3.one).sqrMagnitude < 1e-6f;

        private bool DepthEnabled => occlusion.isActiveAndEnabled &&
            occlusion.currentEnvironmentDepthMode != EnvironmentDepthMode.Disabled;

        private void Update()
        {
            if (newestNs != 0 && !Tracking) scene.ResetFrame();
            // Wipe each expired slot once, even when the provider stalls.
            double cutoff = Time.unscaledTimeAsDouble - MaxAgeSeconds;
            foreach (var frame in frames)
                if (frame != null && frame.TimestampNs != 0 && frame.CapturedAt < cutoff)
                    frame.Invalidate();
        }

        private void Capture(ARCameraFrameEventArgs args)
        {
            if (!Tracking)
            {
                if (newestNs != 0) scene.ResetFrame();
                return;
            }
            long ns = args.timestampNs ?? 0;
            // A provider clock restart must not leave the previous coordinate frame alive.
            // Ignore small reordering, and discard the discontinuous frame itself.
            if (ns > 0 && newestNs - ns > 500_000_000L)
            {
                scene.ResetFrame();
                return;
            }
            if (!DepthEnabled || !scene.isActiveAndEnabled || ns <= newestNs ||
                !args.displayMatrix.HasValue || !TrySensorPose(args.displayMatrix.Value, out Pose pose) ||
                !cameraManager.TryGetIntrinsics(out var intrinsics) ||
                !occlusion.TryAcquireEnvironmentDepthCpuImage(out var depth)) return;

            using (depth)
            {
                if (!depth.valid || !(depth.timestamp > newestDepthTime) ||
                    !(Math.Abs(depth.timestamp - ns * 1e-9) <= MaxSkewSeconds) ||
                    !ValidCalibration(intrinsics, depth)) return;

                var frame = frames[next] ??= new Frame();
                if (frame.TimestampNs != 0) frame.Invalidate();
                try
                {
                    if (!CopyDepth(depth, frame)) return;
                    var size = intrinsics.resolution;
                    var focal = intrinsics.focalLength;
                    var principal = intrinsics.principalPoint;
                    frame.Projection = new CameraProjection(size.x, size.y, focal.x, focal.y, principal.x, principal.y);
                    frame.SensorPose = pose;
                    frame.Resolution = size;
                    frame.OpticalAxis = new Vector2(principal.x / size.x, principal.y / size.y);
                    frame.CapturedAt = Time.unscaledTimeAsDouble;
                    frame.TimestampNs = newestNs = ns;
                    newestDepthTime = depth.timestamp;
                    next = (next + 1) % frames.Length;
                }
                finally
                {
                    // The confidence copy can fail after depth has already been written.
                    if (frame.TimestampNs == 0) frame.Invalidate();
                }
            }
            FrameReady?.Invoke(ns);
        }

        // AR Foundation 6 row-major display transform includes a vertical flip.
        // Recover the raw sensor's right axis in the display-oriented camera frame.
        // CameraProjection already flips +v (down) to Unity's +Y (up).
        private bool TrySensorPose(Matrix4x4 m, out Pose pose)
        {
            pose = default;
            var right = new Vector2(m.m00, m.m10).normalized;
            var down = new Vector2(m.m01, m.m11).normalized;
            if (!(right.x * down.y - right.y * down.x < -0.999f)) return false;
            float degrees = Mathf.Atan2(right.y, right.x) * Mathf.Rad2Deg;
            pose = new Pose(transform.position, transform.rotation * Quaternion.AngleAxis(degrees, Vector3.forward));
            return true;
        }

        private static bool ValidCalibration(XRCameraIntrinsics intrinsics, XRCpuImage depth)
        {
            var size = intrinsics.resolution;
            var f = intrinsics.focalLength;
            var p = intrinsics.principalPoint;
            return size.x > 0 && size.y > 0 && depth.width >= 3 && depth.height >= 3 &&
                f.x > 0 && f.x < float.PositiveInfinity && f.y > 0 && f.y < float.PositiveInfinity &&
                p.x >= 0 && p.x < size.x && p.y >= 0 && p.y < size.y &&
                Math.Abs((double)size.x * depth.height / size.y - depth.width) <= 1;
        }

        private bool CopyDepth(XRCpuImage image, Frame frame)
        {
            bool meters = image.format == XRCpuImage.Format.DepthFloat32;
            if ((!meters && image.format != XRCpuImage.Format.DepthUint16) || image.planeCount != 1)
                return false;
            var plane = image.GetPlane(0);
            if (!CopyPlane(plane, ref frame.DepthBytes)) return false;

            // Some providers supply no confidence image. The local median and
            // centre agreement checks in DepthPlane still apply in that case.
            byte[] mask = null;
            int row = 0, pixel = 0;
            if (occlusion.TryAcquireEnvironmentDepthConfidenceCpuImage(out var confidence))
            {
                using (confidence)
                {
                    if (!confidence.valid || confidence.format != XRCpuImage.Format.OneComponent8 ||
                        confidence.width != image.width || confidence.height != image.height ||
                        confidence.planeCount != 1 || !(Math.Abs(confidence.timestamp - image.timestamp) < 0.001))
                        return false;
                    var cp = confidence.GetPlane(0);
                    if (!CopyPlane(cp, ref frame.ConfidenceBytes)) return false;
                    mask = frame.ConfidenceBytes;
                    row = cp.rowStride;
                    pixel = cp.pixelStride;
                }
            }
            // ARCore uses 0..255. ARKit uses 0, 1, 2 for low, medium and high.
            byte threshold = Application.platform == RuntimePlatform.Android ? (byte)128 : (byte)1;
            frame.Depth = new DepthPlane(frame.DepthBytes, image.width, image.height, plane.rowStride,
                plane.pixelStride, meters, mask, row, pixel, threshold);
            return true;
        }

        private static bool CopyPlane(XRCpuImage.Plane plane, ref byte[] buffer)
        {
            var data = plane.data;
            if (!data.IsCreated || data.Length == 0 || data.Length > 2 * 1024 * 1024) return false;
            if (buffer == null || buffer.Length != data.Length) buffer = new byte[data.Length];
            data.CopyTo(buffer);
            return true;
        }

        private Frame FindFrame(long timestampNs)
        {
            if (!isActiveAndEnabled || !Tracking || !DepthEnabled || !scene.isActiveAndEnabled ||
                timestampNs <= 0) return null;
            foreach (var frame in frames)
            {
                if (frame == null || frame.TimestampNs != timestampNs) continue;
                double age = Time.unscaledTimeAsDouble - frame.CapturedAt;
                return age >= 0 && age <= MaxAgeSeconds ? frame : null;
            }
            return null;
        }

        /// <summary>
        /// Call once per selected FrameReady timestamp, before later CopyVisible
        /// reads advance the map clock. Integrate a depth grid with the stored pose even if
        /// the phone has already moved. The caller owns and clears the surface map
        /// when SpatialScene.FrameReset fires. No work unless explicitly requested.
        /// </summary>
        public bool IntegrateSurface(SurfaceMap map, long timestampNs)
        {
            Frame frame = FindFrame(timestampNs);
            if (map == null || frame == null) return false;
            surfaceSamples ??= new List<Point>(GridColumns * GridRows);
            surfaceSamples.Clear();
            for (int row = 1; row <= GridRows; row++)
            for (int col = 1; col <= GridColumns; col++)
            {
                float u = (float)col / (GridColumns + 1);
                float v = (float)row / (GridRows + 1);
                // TrySample checks the central 3x3 patch and its confidence.
                if (frame.Depth.TrySample(u - 0.03f, v - 0.03f, 0.06f, 0.06f, out float z) &&
                    frame.Projection.TryUnproject(u * frame.Resolution.x, v * frame.Resolution.y, z, out Point point))
                    surfaceSamples.Add(point);
            }
            if (surfaceSamples.Count == 0) return false;
            var p = frame.SensorPose.position;
            var q = frame.SensorPose.rotation;
            return map.Integrate(scene.FrameId, frame.CapturedAt, new Point(p.x, p.y, p.z),
                new Rotation(q.x, q.y, q.z, q.w), surfaceSamples);
        }

        /// <summary>
        /// Manually label the point on the optical axis of the tracked world camera.
        /// The matching reticle projects camera.forward, not a fixed screen centre.
        /// </summary>
        public MemoryChange? ObserveOpticalAxis(string id, MemoryLayer layer, long timestampNs)
        {
            Frame frame = FindFrame(timestampNs);
            if (frame == null) return null;
            var uv = frame.OpticalAxis;
            return Observe(id, layer, new Rect(uv.x - 0.03f, uv.y - 0.03f, 0.06f, 0.06f), frame);
        }

        /// <summary>
        /// Use the external detector's raw normalized RGB box and matching FrameReady
        /// timestamp, on the main thread. Null means no accepted measurement.
        /// Only the suggested class is returned. SpatialScene.Observation supplies
        /// the world point. Use a new anonymous ID for any storage layer change
        /// or a separate, manually confirmed landmark.
        /// </summary>
        public DetectionCandidate? ObserveDetection(string anonymousTrackId, string label, float score,
            Rect normalizedBox, long timestampNs, bool isMoving = false)
        {
            if (!DetectionCandidate.TryCreate(label, score, out var candidate, isMoving)) return null;
            if (!ObserveBox(anonymousTrackId, candidate.StorageLayer, normalizedBox, timestampNs).HasValue)
                return null;
            return candidate;
        }

        /// <summary>
        /// Main thread only. Pass the original raw RGB image box (top-left, +x right,
        /// +y down, normalized to 0..1). Undo model padding, rotation and mirroring first.
        /// Submit one track ID per frame in capture order. Null means unavailable.
        /// </summary>
        public MemoryChange? ObserveBox(string id, MemoryLayer layer, Rect normalizedBox, long timestampNs) =>
            Observe(id, layer, normalizedBox, FindFrame(timestampNs));

        private MemoryChange? Observe(string id, MemoryLayer layer, Rect box, Frame frame)
        {
            if (frame == null || frame.TimestampNs < lastObservedNs || string.IsNullOrWhiteSpace(id) ||
                (layer != MemoryLayer.Instant && layer != MemoryLayer.Temporary && layer != MemoryLayer.Persistent) ||
                !frame.Depth.TrySample(box.x, box.y, box.width, box.height, out float z) ||
                !frame.Observed.Add(id)) return null;
            Vector2 pixel = new Vector2(box.center.x * frame.Resolution.x, box.center.y * frame.Resolution.y);
            lastObservedNs = frame.TimestampNs;
            return scene.ObservePixel(id, layer, frame.Projection, pixel, z, frame.SensorPose, frame.CapturedAt, true);
        }
    }
}
