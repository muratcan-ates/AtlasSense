using System;
using AtlasSense;

internal static class DepthTests
{
    public static readonly Action[] Cases =
    {
        PaddedDepthInMillimeters, FloatDepthAndInvalidCenter, DepthConsensus,
        InvalidDepthLayoutAndBox, LowConfidenceDepth
    };

    private static void Check(bool pass)
    {
        if (!pass) throw new Exception("Unexpected depth sample.");
    }

    private static byte[] PaddedMillimeters()
    {
        var bytes = new byte[100];
        for (int y = 1; y <= 3; y++)
        for (int x = 2; x <= 4; x++)
            BitConverter.GetBytes((ushort)1750).CopyTo(bytes, 20 * y + 3 * x);
        return bytes;
    }

    private static void PaddedDepthInMillimeters()
    {
        var depth = new DepthPlane(PaddedMillimeters(), 5, 5, 20, 3, false);
        Check(depth.TrySample(0.4f, 0.2f, 0.6f, 0.6f, out float z) && z == 1.75f);
        Check(!depth.TrySample(0, 0, 1, 1, out _));
    }

    private static void FloatDepthAndInvalidCenter()
    {
        var bytes = new byte[48];
        for (int y = 0; y < 3; y++)
        for (int x = 0; x < 3; x++)
            BitConverter.GetBytes(2.5f).CopyTo(bytes, 16 * y + 4 * x);
        var depth = new DepthPlane(bytes, 3, 3, 16, 4, true);
        Check(depth.TrySample(0, 0, 1, 1, out float z) && z == 2.5f);
        foreach (float invalid in new[] { 0f, 0.2f, 5.01f, float.NaN, float.PositiveInfinity, 1f })
        {
            BitConverter.GetBytes(invalid).CopyTo(bytes, 20);
            Check(!depth.TrySample(0, 0, 1, 1, out _));
        }
    }

    private static void DepthConsensus()
    {
        var bytes = PaddedMillimeters();
        var depth = new DepthPlane(bytes, 5, 5, 20, 3, false);
        BitConverter.GetBytes((ushort)4200).CopyTo(bytes, 26);
        BitConverter.GetBytes((ushort)0).CopyTo(bytes, 29);
        Check(depth.TrySample(0.4f, 0.2f, 0.6f, 0.6f, out float z) && z == 1.75f);
        BitConverter.GetBytes((ushort)3000).CopyTo(bytes, 32);
        Check(!depth.TrySample(0.4f, 0.2f, 0.6f, 0.6f, out _));
    }

    private static void InvalidDepthLayoutAndBox()
    {
        var bytes = PaddedMillimeters();
        Check(!new DepthPlane(bytes, 5, 5, 20, 1, false).TrySample(0, 0, 1, 1, out _));
        Check(!new DepthPlane(bytes, 5, 5, 28, 3, false).TrySample(0, 0, 1, 1, out _));
        var depth = new DepthPlane(bytes, 5, 5, 20, 3, false);
        Check(!depth.TrySample(float.NaN, 0, 1, 1, out _));
        Check(!depth.TrySample(0.4f, -0.01f, 0.6f, 1, out _));
        Check(!depth.TrySample(0.4f, 0, 0.61f, 1, out _));
        Check(!depth.TrySample(0.6f, 0.4f, 0.2f, 0.2f, out _));
    }

    private static void LowConfidenceDepth()
    {
        var confidence = new byte[40];
        Array.Fill(confidence, (byte)200);
        var depth = new DepthPlane(PaddedMillimeters(), 5, 5, 20, 3, false, confidence, 8, 1, 128);
        Check(depth.TrySample(0.4f, 0.2f, 0.6f, 0.6f, out _));
        confidence[19] = 127;
        Check(!depth.TrySample(0.4f, 0.2f, 0.6f, 0.6f, out _));
    }
}
