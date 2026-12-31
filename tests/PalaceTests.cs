using System;
using System.Linq;
using System.Numerics;
using System.Text.Json;
using AtlasSense;
using static AtlasSense.MemoryLayer;
using static CoreTests;

internal static class PalaceTests
{
    public static readonly Action[] Cases =
    {
        SelectPersistentOnly, FreezeConfirmedPosition, ReorderRoute, RecallGeometry,
        PalaceJsonRoundTrip, RejectMixedFramesAndLayers, RejectCorruptRoute
    };

    private const string Frame = "local-campus-01";
    private static readonly Vector3 Gate = new Vector3(2, 1, -3);
    private static readonly Vector3 Ramp = new Vector3(5, 5, -3);

    private static SpatialEntry Observe(string id, MemoryLayer layer, Vector3 point)
    {
        var memory = new SpatialMemory();
        memory.Observe(id, layer, point, 0);
        return memory.Snapshot(0).Single();
    }

    private static MemoryPalace Route()
    {
        var palace = new MemoryPalace("Kampüs", Frame);
        palace.Add(Frame, Observe("gate", Persistent, Gate), "Kapı", "Yüksek kemer");
        palace.Add(Frame, Observe("ramp", Persistent, Ramp), "Rampa");
        palace.Add(Frame, Observe("wall", Persistent, Vector3.Zero), "Duvar");
        return palace;
    }

    private static void SelectPersistentOnly()
    {
        var palace = new MemoryPalace("Kampüs", Frame);
        Reject(() => palace.Add(Frame, Observe("track", Instant, Gate), "Yaya"));
        Reject(() => palace.Add(Frame, Observe("cone", Temporary, Gate), "Koni"));
        var gate = Observe("gate", Persistent, Gate);
        Reject(() => palace.Add("other", gate, "Kapı"));
        Reject(() => palace.Add(Frame, gate, "  "));
        Check(palace.Count == 0 && palace.Export().loci.Length == 0);
        palace.Add(Frame, gate, "Kapı");
        Reject(() => palace.Add(Frame, gate, "Başka ad"));
        Check(palace.Count == 1);
    }

    private static void FreezeConfirmedPosition()
    {
        var memory = new SpatialMemory();
        memory.Observe("gate", Persistent, Gate, 0);
        Check(memory.Observe("gate", Persistent, Ramp, 1) == MemoryChange.Pending);
        Check(memory.TryGet("gate", 1, out var confirmed));
        var palace = new MemoryPalace("Kampüs", Frame);
        palace.Add(Frame, confirmed, "Kapı");
        Check(memory.Observe("gate", Persistent, Ramp, 2) == MemoryChange.Moved);
        Check(palace.Recall().Single().Position == Gate);
    }

    private static void ReorderRoute()
    {
        var palace = Route();
        Check(palace.Recall(reverse: true).Select(p => p.Id).SequenceEqual(new[] { "wall", "ramp", "gate" }));
        var copy = palace.Recall();
        copy[0] = default;
        Reject(() => palace.Move(0, palace.Count));
        Reject(() => palace.Move(-1, 0));
        Reject(() => palace.RemoveAt(3));
        palace.Move(0, 2);
        Check(palace.Recall().Select(p => p.Id).SequenceEqual(new[] { "ramp", "wall", "gate" }));
        palace.Move(2, 0);
        palace.RemoveAt(1);
        Check(palace.Count == 2 && palace.Recall()[1].Id == "wall");
        palace.Add(Frame, Observe("ramp", Persistent, Ramp), "Rampa");
        Check(palace.Recall()[2].Id == "ramp");
    }

    private static void RecallGeometry()
    {
        var palace = Route();
        var leg = palace.RelativeTo(0, 1);
        Near(leg.DistanceMeters, 5);
        Near(leg.AzimuthDegrees, 90);
        Near(leg.ElevationDegrees, 53.1301);
        Near(palace.RelativeTo(1, 0).ElevationDegrees, -53.1301);
        Near(palace.RelativeTo(0, 1, 90).AzimuthDegrees, 0);
        Reject(() => palace.RelativeTo(0, 3));
    }

    private static void PalaceJsonRoundTrip()
    {
        var palace = Route();
        palace.Move(2, 0);
        var options = new JsonSerializerOptions { IncludeFields = true };
        var json = JsonSerializer.Serialize(palace.Export(), options);
        var data = JsonSerializer.Deserialize<PalaceData>(json, options);
        var restored = MemoryPalace.Import(data, Frame);
        data.loci[1].xyz[0] = 500;
        var edited = restored.Export();
        edited.loci[1].label = "Changed";
        edited.loci[1].xyz[1] = -500;
        Check(restored.FrameId == Frame && restored.Name == "Kampüs");
        Check(restored.Recall().SequenceEqual(palace.Recall()));
        Check(restored.Recall()[1].Memo == "Yüksek kemer");
        Check(MemoryPalace.Import(new MemoryPalace("Empty", Frame).Export()).Count == 0);
    }

    private static void RejectMixedFramesAndLayers()
    {
        var data = Route().Export();
        Reject(() => MemoryPalace.Import(data, "different"));
        data.loci[2].frameId = "different";
        Reject(() => MemoryPalace.Import(data));
        data.loci[2].frameId = Frame;
        foreach (var layer in new[] { Instant, Temporary, (MemoryLayer)0 })
        {
            data.loci[1].layer = layer;
            Reject(() => MemoryPalace.Import(data));
        }
    }

    private static void RejectCorruptRoute()
    {
        Reject(() => MemoryPalace.Import(null));
        Action<PalaceData>[] corruptions =
        {
            d => d.version++, d => d.frameId = "", d => d.name = null, d => d.loci = null,
            d => d.loci[1] = null, d => d.loci[1].id = d.loci[0].id, d => d.loci[0].id = "",
            d => d.loci[1].label = " ", d => d.loci[1].memo = null,
            d => d.loci[1].xyz = null, d => d.loci[1].xyz = new float[2],
            d => d.loci[1].xyz[0] = float.NaN, d => d.loci[1].xyz[2] = float.NegativeInfinity
        };
        foreach (var corrupt in corruptions)
        {
            var data = Route().Export();
            corrupt(data);
            Reject(() => MemoryPalace.Import(data));
        }
    }
}
