using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;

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
        private ARCameraManager cameraManager;
        private AROcclusionManager occlusion;
        private SpatialScene scene;
        private int next;
        private long newestNs, lastObservedNs;
        private double newestDepthTime;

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
            internal Pose SensorPose;
            internal DepthPlane Depth;
            internal byte[] DepthBytes, ConfidenceBytes;
            internal readonly HashSet<string> Observed = new HashSet<string>();
        }

        private void OnEnable()
        {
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
            Array.Clear(frames, 0, frames.Length);
            next = 0;
            newestNs = lastObservedNs = 0;
            newestDepthTime = 0;
        }

        private void OnStateChanged(ARSessionStateChangedEventArgs args)
        {
            if (args.state != ARSessionState.SessionTracking && newestNs != 0) scene.ResetFrame();
        }

        private bool Tracking => ARSession.state == ARSessionState.SessionTracking &&
            cameraManager.isActiveAndEnabled && cameraManager.currentFacingDirection == CameraFacingDirection.World &&
            (transform.lossyScale - Vector3.one).sqrMagnitude < 1e-6f;

        private bool DepthEnabled => occlusion.isActiveAndEnabled &&
            occlusion.currentEnvironmentDepthMode != EnvironmentDepthMode.Disabled;

        private void Update()
        {
            if (newestNs != 0 && !Tracking) scene.ResetFrame();
            // Drop old camera buffers even if a provider stops producing images.
            double cutoff = Time.unscaledTimeAsDouble - MaxAgeSeconds;
            for (int i = 0; i < frames.Length; i++)
                if (frames[i] != null && frames[i].CapturedAt < cutoff) frames[i] = null;
        }

        private void Capture(ARCameraFrameEventArgs args)
        {
            long ns = args.timestampNs ?? 0;
            if (!Tracking || !DepthEnabled || !scene.isActiveAndEnabled || ns <= newestNs ||
                !args.displayMatrix.HasValue || !TrySensorPose(args.displayMatrix.Value, out Pose pose) ||
                !cameraManager.TryGetIntrinsics(out var intrinsics) ||
                !occlusion.TryAcquireEnvironmentDepthCpuImage(out var depth)) return;

            using (depth)
            {
                if (!depth.valid || !(depth.timestamp > newestDepthTime) ||
                    !(Math.Abs(depth.timestamp - ns * 1e-9) <= MaxSkewSeconds) ||
                    !ValidCalibration(intrinsics, depth)) return;

                var frame = frames[next] ?? new Frame();
                frame.TimestampNs = 0; // Invalidate the slot before overwriting its buffers.
                if (!CopyDepth(depth, frame)) return;
                var size = intrinsics.resolution;
                var focal = intrinsics.focalLength;
                var principal = intrinsics.principalPoint;
                frame.Projection = new CameraProjection(size.x, size.y, focal.x, focal.y, principal.x, principal.y);
                frame.SensorPose = pose;
                frame.Resolution = size;
                frame.CapturedAt = Time.unscaledTimeAsDouble;
                frame.TimestampNs = newestNs = ns;
                frame.Observed.Clear();
                newestDepthTime = depth.timestamp;
                frames[next] = frame;
                next = (next + 1) % frames.Length;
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

        /// <summary>
        /// Main thread only. Pass the original raw RGB image box (top-left, +x right,
        /// +y down, normalized to 0..1). Undo model padding, rotation and mirroring first.
        /// Submit one track ID per frame in capture order. Null means unavailable.
        /// </summary>
        public MemoryChange? ObserveBox(string id, MemoryLayer layer, Rect normalizedBox, long timestampNs)
        {
            if (!isActiveAndEnabled || !Tracking || !DepthEnabled || !scene.isActiveAndEnabled ||
                timestampNs <= 0 || timestampNs < lastObservedNs || string.IsNullOrWhiteSpace(id) ||
                (layer != MemoryLayer.Instant && layer != MemoryLayer.Temporary && layer != MemoryLayer.Persistent))
                return null;

            foreach (var frame in frames)
            {
                if (frame == null || frame.TimestampNs != timestampNs) continue;
                Rect box = normalizedBox;
                if (Time.unscaledTimeAsDouble - frame.CapturedAt > MaxAgeSeconds ||
                    !frame.Depth.TrySample(box.x, box.y, box.width, box.height, out float z) ||
                    !frame.Observed.Add(id)) return null;
                Vector2 pixel = new Vector2(box.center.x * frame.Resolution.x, box.center.y * frame.Resolution.y);
                lastObservedNs = timestampNs;
                return scene.ObservePixel(id, layer, frame.Projection, pixel, z, frame.SensorPose, frame.CapturedAt, true);
            }
            return null;
        }
    }
}
