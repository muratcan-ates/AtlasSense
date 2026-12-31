using System;
using System.Numerics;

namespace AtlasSense
{
    /// <summary>
    /// Unproject an undistorted camera pixel into a local, Unity-style camera frame.
    /// The depth and pixel must be registered to the same intrinsics and timestamp.
    /// </summary>
    public readonly struct CameraProjection
    {
        private readonly float fx, fy, cx, cy;
        private readonly int width, height;

        public CameraProjection(int width, int height, float fx, float fy, float cx, float cy)
        {
            if (width <= 0 || height <= 0 || !Positive(fx) || !Positive(fy) ||
                !Finite(cx) || !Finite(cy))
                throw new ArgumentException("Expected valid image dimensions and intrinsics.");
            this.width = width;
            this.height = height;
            this.fx = fx;
            this.fy = fy;
            this.cx = cx;
            this.cy = cy;
        }

        // u is rightwards and v downwards from the top left. Z is axial depth, not ray length.
        public bool TryUnproject(float u, float v, float zMeters, out Vector3 local)
        {
            local = default;
            if (!(u >= 0 && u < width && v >= 0 && v < height) || !Positive(zMeters)) return false;
            float x = (u - cx) / fx * zMeters;
            float y = (cy - v) / fy * zMeters;
            if (!Finite(x) || !Finite(y)) return false;
            local = new Vector3(x, y, zMeters);
            return true;
        }

        private static bool Positive(float value) => value > 0 && Finite(value);
        private static bool Finite(float value) => !float.IsNaN(value) && !float.IsInfinity(value);
    }
}
