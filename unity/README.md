# AtlasSense for Unity 6

`AtlasSense.Runtime` includes camera projection, a per-frame object store, classification and ordered landmark recall. Positions are in metres with positive X right, Y up, Z forward. Always give each person a temporary anonymous track ID.

## Simulated route

Install the package from disk. Import the **Palace Lab** sample. Add `PalaceLab` to a blank GameObject and enter Play mode. The sample uses three synthetic landmarks and works without a camera. It is an engineering example, with no audio or haptics.

Select **Üç durağı onayla ve çalış** and then **İkinci gözlemi karşılaştır**. The second observation moves a cone near the building entrance and adds a barrier near the metro entrance. Try reversing the rehearsal. The change report leaves the three original stops intact.

## Depth Probe

Import this sample **only after** installing AR Foundation 6.x and the matching ARCore or ARKit provider. Enable the provider for the mobile build target. Follow its device, depth capability, camera permission and project setup requirements.

1. Start with an AR Session and a tracked world-facing camera under a unit-scale XR Origin. Enable ARCameraBackground and ARCameraManager.
2. Add AROcclusionManager and request environment depth. Add SpatialScene, ARDepthMapper and the imported DepthProbe component to that same camera.
3. On a supported physical device, stay still, choose the label manually and take a reading. The raw CPU image centre may differ from the displayed centre. A valid reading gives a local XYZ position and camera-relative angles. After three seconds with no valid reading, the sample reports unavailable data.
4. Compare against marked reference distances in a controlled environment. Test both orientations, tracking loss and unavailable depth. No physical device has been validated in this release.

The optional AR assembly is gated by the AR Foundation package version. The sensor bridge expects matching raw RGB and depth fields of view, calibration and orientation. It pairs camera and depth timestamps within 20 ms, retains a maximum of eight frames for 500 ms, and rejects inconsistent 3×3 samples. The pose uses the tracked camera transform during the frame callback. Validate provider-specific display transforms and depth-confidence encodings before relying on coordinates.

## Connect a detector

Subscribe to `ARDepthMapper.FrameReady`. Match the provider timestamp to the original RGB image used by your detector. Undo model padding, rotation, mirroring and resizing. Provide normalized top-left boxes on the main thread, once per track per image, in capture order.

```csharp
var layer = DetectionClassifier.Classify(label, isMoving, userConfirmed);
MemoryChange? change = mapper.ObserveBox(anonymousTrackId, layer, rawBox, timestampNs);
```

A null result means that the measurement was rejected. Give a new ID when a track changes layer. `SpatialScene.Observation` emits accepted updates. A pending landmark change keeps the last confirmed position. `ResetFrame()` invalidates local positions. Do not reuse stale detections or align a new session by matching names alone.

```csharp
var palace = new MemoryPalace("Kampüs", scene.FrameId);
if (scene.TryRemember(palace, id, "Ana giriş", "Taş kemer"))
{
    string json = JsonUtility.ToJson(palace.Export());
    var saved = MemoryPalace.Import(JsonUtility.FromJson<PalaceData>(json));
    PalaceLocus[] returnTrip = saved.Recall(reverse: true);
}
```

Store exported data only with user consent. A saved route is for rehearsal. A frame ID is not a world anchor. This package contains no native object detector, crowdsourced change feed or cross-session localization. The browser demo uses its own detector and relative geometry.

## Compare two observations

Once a saved stop has been observed in the last two seconds, capture a reference. The constructor rejects a missing fresh stop or a mismatched frame. Keep the instance until the route changes or tracking resets.

```csharp
// At the reference observation, after TryRemember
var review = new PalaceReview(palace, scene.FrameId, scene.Snapshot(), Time.unscaledTimeAsDouble);

// Later, after new accepted observations in the same tracked map
if (review.TryCompare(scene.FrameId, scene.Snapshot(), Time.unscaledTimeAsDouble, out var changes))
{
    foreach (var change in changes)
        Debug.Log($"{change.LocusId} • {change.Kind}");
}
```

Use stable track IDs that are never recycled within the map. Measurements must be newer than the reference and less than two seconds old. Only saved landmarks from the reference are eligible. A new or moved temporary object is associated with the closest such landmark within 2 m in 3D. The default movement threshold is 0.75 m. Confirmed movement of a saved landmark is also reported. Results always refer to the original snapshot. No step overwrites the palace or asserts that an unseen item was removed. A false return indicates insufficient comparable data. An empty result does not establish a clear path.
