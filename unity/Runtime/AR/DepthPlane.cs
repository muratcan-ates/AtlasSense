using System;

namespace AtlasSense
{
    // View over copied XRCpuImage bytes. Strides may include padding between pixels and rows.
    internal readonly struct DepthPlane
    {
        private readonly byte[] data, confidence;
        private readonly int columns, rows, rowStride, pixelStride, confidenceRow, confidencePixel;
        private readonly bool floatMeters;
        private readonly byte minimumConfidence;

        internal DepthPlane(byte[] bytes, int width, int height, int rowStride, int pixelStride,
            bool floatMeters, byte[] confidence = null, int confidenceRow = 0,
            int confidencePixel = 0, byte minimumConfidence = 1)
        {
            data = bytes;
            columns = width;
            rows = height;
            this.rowStride = rowStride;
            this.pixelStride = pixelStride;
            this.floatMeters = floatMeters;
            this.confidence = confidence;
            this.confidenceRow = confidenceRow;
            this.confidencePixel = confidencePixel;
            this.minimumConfidence = minimumConfidence;
        }

        private bool Fits(byte[] bytes, int row, int pixel, int size)
        {
            long used = (columns - 1L) * pixel + size;
            return bytes != null && pixel >= size && row >= used && (rows - 1L) * row + used <= bytes.Length;
        }

        // Sample a 3x3 patch entirely inside the detection. Reject inconsistent surfaces,
        // holes at the centre and points beyond this prototype's supported depth range.
        internal bool TrySample(float left, float top, float width, float height, out float meters)
        {
            meters = 0;
            if (!(left >= 0 && top >= 0 && width > 0 && height > 0 &&
                  left + width <= 1 && top + height <= 1) ||
                columns < 3 || rows < 3 || !BitConverter.IsLittleEndian ||
                !Fits(data, rowStride, pixelStride, floatMeters ? 4 : 2) ||
                (confidence != null && !Fits(confidence, confidenceRow, confidencePixel, 1)))
                return false;

            int x = (int)((left + width * 0.5f) * columns);
            int y = (int)((top + height * 0.5f) * rows);
            if (x - 0.5f < left * columns || x + 1.5f > (left + width) * columns ||
                y - 0.5f < top * rows || y + 1.5f > (top + height) * rows)
                return false;

            Span<float> sorted = stackalloc float[9];
            int count = 0;
            float center = 0;
            for (int j = y - 1; j <= y + 1; j++)
            for (int i = x - 1; i <= x + 1; i++)
            {
                if (confidence != null && confidence[j * confidenceRow + i * confidencePixel] < minimumConfidence)
                    continue;
                int offset = j * rowStride + i * pixelStride;
                float z = floatMeters ? BitConverter.ToSingle(data, offset) : BitConverter.ToUInt16(data, offset) / 1000f;
                if (!(z >= 0.3f && z <= 5f)) continue;
                if (i == x && j == y) center = z;
                int k = count++;
                while (k > 0 && sorted[k - 1] > z)
                {
                    sorted[k] = sorted[k - 1];
                    k--;
                }
                sorted[k] = z;
            }

            if (count < 7 || center == 0) return false;
            float median = sorted[count / 2];
            float tolerance = Math.Max(0.1f, median * 0.1f);
            if (Math.Abs(center - median) > tolerance) return false;
            int agreeing = 0;
            for (int i = 0; i < count; i++)
                if (Math.Abs(sorted[i] - median) <= tolerance) agreeing++;
            if (agreeing < 7) return false;
            meters = median;
            return true;
        }
    }
}
