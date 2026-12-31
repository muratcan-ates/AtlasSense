using System;
using static AtlasSense.DetectionClassifier;
using static AtlasSense.MemoryLayer;
using static CoreTests;

internal static class ClassifierTests
{
    public static readonly Action[] Cases = { HumanPrivacy, TemporaryFixtures, ConfirmedStructure };

    private static void HumanPrivacy()
    {
        foreach (var label in new[] { " person ", "pedestrian", "YAYA", "İNSAN", "KİŞİ" })
            Check(Classify(label, confirmedLandmark: true) == Instant);
        Check(Classify("car", isMoving: true) == Instant);
        Check(Classify("car") == Temporary);
        Reject(() => Classify(" "));
    }

    private static void TemporaryFixtures()
    {
        foreach (var label in new[] { "traffic_cone", "trafik konisi", "duba", "ÇÖP KUTUSU", "trash-bin" })
            Check(Classify(label, isMoving: true, confirmedLandmark: true) == Temporary);
    }

    private static void ConfirmedStructure()
    {
        foreach (var label in new[] { "BİNA KÖŞESİ", "building corner", "metro_girisi", "ramp" })
        {
            Check(Classify(label) == Temporary);
            Check(Classify(label, confirmedLandmark: true) == Persistent);
            Check(Classify(label, isMoving: true, confirmedLandmark: true) == Instant);
        }
        Check(Classify("unknown", confirmedLandmark: true) == Temporary);
        Check(Classify("Pizza Hut", confirmedLandmark: true) == Temporary);
    }
}
