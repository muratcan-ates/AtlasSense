using System;
using System.Numerics;

namespace AtlasSense
{
    /// <summary>Listener space: +X right, +Y up, +Z forward. Positive yaw turns right.</summary>
    public readonly struct SpatialCue
    {
        public Vector3 RelativePosition { get; }
        public float DistanceMeters { get; }
        public float AzimuthDegrees { get; }
        public float ElevationDegrees { get; }

        private SpatialCue(double right, double up, double forward)
        {
            double horizontal = Math.Sqrt(right * right + forward * forward);
            double distance = Math.Sqrt(horizontal * horizontal + up * up);
            if (distance > float.MaxValue)
                throw new ArgumentOutOfRangeException(nameof(distance));

            RelativePosition = new Vector3((float)right, (float)up, (float)forward);
            DistanceMeters = (float)distance;
            // At the poles (+/-90 elevation), azimuth is undefined. Use zero by convention.
            AzimuthDegrees = horizontal == 0 ? 0 : (float)(Math.Atan2(right, forward) * 180 / Math.PI);
            ElevationDegrees = distance == 0 ? 0 : (float)(Math.Atan2(up, horizontal) * 180 / Math.PI);
        }

        public static SpatialCue From(Vector3 source, Vector3 listener, float yawDegrees)
        {
            ValidatePosition(source, nameof(source));
            ValidatePosition(listener, nameof(listener));
            if (!Finite(yawDegrees)) throw new ArgumentOutOfRangeException(nameof(yawDegrees));

            double yaw = (yawDegrees % 360) * Math.PI / 180;
            double sin = Math.Sin(yaw);
            double cos = Math.Cos(yaw);
            double x = (double)source.X - listener.X;
            double z = (double)source.Z - listener.Z;
            return new SpatialCue(x * cos - z * sin, (double)source.Y - listener.Y, x * sin + z * cos);
        }

        internal static void ValidatePosition(Vector3 position, string name)
        {
            if (!Finite(position.X) || !Finite(position.Y) || !Finite(position.Z))
                throw new ArgumentOutOfRangeException(name, "Coordinates must be finite.");
        }

        private static bool Finite(float value) => !float.IsNaN(value) && !float.IsInfinity(value);
    }
}
