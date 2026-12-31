# AtlasSense 0.5.0 for Unity 6

`AtlasSense.Runtime` includes camera projection, sparse 3D surface mapping, a local object store, classification and ordered landmark recall. Positions are in metres with positive X right, Y up, Z forward. Always give each person a temporary anonymous track ID.

## Simulated route

Install the package from disk. Import the **Palace Lab** sample. Add `PalaceLab` to a blank GameObject and enter Play mode. The sample uses three synthetic landmarks and works without a camera. It is an engineering example, with no audio or haptics.

Select **Üç durağı onayla ve çalış** and then **İkinci gözlemi karşılaştır**. The second observation moves a cone near the building entrance and adds a barrier near the metro entrance. Try reversing the rehearsal. The change report leaves the three original stops intact.

## Set up the camera samples

Use a dedicated test scene. Keep your feet still and move only the phone. The samples have not been validated in the Unity Editor or on a physical device. Never use them for navigation or to decide whether an area is clear.

1. Install AR Foundation 6.x and the matching ARCore or ARKit provider before importing **Motion Map** or **Depth Probe** from the package's Samples tab. Enable the provider for your mobile build target. Check camera permissions and device support for environment depth CPU images.
2. Create one enabled AR Session and request **Position And Rotation** tracking. Place a world-facing camera under a unit-scale XR Origin. Configure the camera's **Tracked Pose Driver** for both position and rotation (6DoF), with both pose inputs bound. Enable `ARCameraBackground` and `ARCameraManager`.
3. Add `AROcclusionManager`. Enable **Environment Depth Mode** and switch **Temporal Smoothing** off. Use raw depth registered to the RGB image and its matching confidence plane. Pairing temporally smoothed depth with raw confidence can mix measurements from different frames. See [AR Occlusion Manager settings](https://docs.unity3d.com/Packages/com.unity.xr.arfoundation@6.0/manual/features/occlusion/occlusion-manager.html#ar-occlusion-manager-settings).
4. Add `SpatialScene`, `ARDepthMapper` and one imported sample component to that same camera. Assign the AR Session to the mapper's **Session** field or let the mapper find the active session on enable. The mapper requires the session's [current tracking mode](https://docs.unity3d.com/Packages/com.unity.xr.arfoundation@6.0/api/UnityEngine.XR.ARFoundation.ARSession.html#UnityEngine_XR_ARFoundation_ARSession_currentTrackingMode) to be `PositionAndRotation`. Rotation-only tracking invalidates the local map. Use `MotionMap` for live mapping or `DepthProbe` for a single reading.

### Check sensor alignment

The AR assembly is enabled only for AR Foundation 6.x. The bridge requires uncropped raw RGB and depth with the same field of view, calibration, sensor orientation and clock. Camera and depth timestamps must agree within 20 ms. A supplied confidence image must register pixel-for-pixel with the raw depth, with the same dimensions and less than 1 ms timestamp difference. If the provider supplies no confidence image, the bridge still checks the local 3×3 depth patch. Verify the provider's confidence encoding and display transform in portrait and landscape.

The bridge buffers at most eight paired frames for up to 500 ms. It wipes expired images and reuses their buffers, releasing them on reset or tracking loss. It records the tracked camera transform during the frame callback. Check stationary reference distances and tracking loss on each device. Fast motion, pose latency, drift and mismatched calibration can displace points.

## Motion Map

1. Aim at a textured stationary surface 0.3–5 m ahead. Wait for the tracking message to clear and for surface dots to appear. Empty regions may have no usable depth.
2. Align the crosshair with the target and hold the phone still. The crosshair follows the optical axis, which can be offset from the screen centre. Choose **Giriş** or **Merdiven** and tap **Sabit olarak onayla** to confirm a landmark. Choose **Koni** or **Çöp kutusu** and tap **Değişken olarak işaretle** for a temporary pin.
3. Slowly turn or shift the phone, then return to the target. The sample reprojects the stored world positions using the current camera on each repaint. Labels outside the field of view are hidden. Distance is measured from the phone to the recorded pin. The sample does not detect later object motion or check whether a nearer surface obscures a label.
4. Tap **Haritayı sil** to reset the entire local scene, including all pins and surface points. The sample stores nothing on disk and cannot recover a map after a tracking reset.

The sample accepts up to 12 manually labelled pins. The paired frame must be at most 120 ms old, with at most 3 cm of camera displacement and 2° of optical-axis change since capture. Temporary pins expire after five minutes. Confirmed landmarks remain until the scene resets. A pause, tracking loss, abrupt pose jump or a gap of over one second between paired frames resets this sample. The overlay hides after 500 ms without paired frames.

The surface layer samples a 20 × 15 depth grid at up to 10 Hz. A 12.5 cm voxel must receive observations from two distinct depth captures before display. The map holds up to 4,096 voxels, expires them after two seconds without an observation and supplies up to 384 recent points to the overlay. Moving objects and people may leave short-lived surface traces. This is a sparse point cloud with no object identities.

To use the surface layer in your own component, call `mapper.IntegrateSurface(map, timestampNs)` inside `FrameReady` before advancing the map clock with `map.CopyVisible(scene.FrameId, Time.unscaledTimeAsDouble, buffer)`. Supply a reusable `System.Numerics.Vector3[]` and draw only the returned count. Clear the map and discard any cached display points on `scene.FrameReset`.

## Depth Probe

Choose the label manually and take a reading. The raw CPU image centre may differ from the displayed centre. A valid reading gives a local XYZ position and camera-relative angles. After three seconds with no valid reading, the sample reports unavailable data.

## Connect a detector

Subscribe to `ARDepthMapper.FrameReady`. Match the provider timestamp to the original RGB image used by your detector. Undo model padding, rotation, mirroring and resizing. Provide normalized top-left boxes on the main thread, once per track per image, in capture order.

```csharp
DetectionCandidate? result = mapper.ObserveDetection(
    anonymousTrackId, label, score, rawBox, timestampNs, isMoving);
if (result.HasValue)
    Debug.Log(result.Value.Kind);
```

A detector must be supplied by the host app. The new browser weights are not native Unity inference code. The bridge accepts `traffic cone` and `trash can` as temporary observations and `storefront` and `entrance` as landmark candidates. Scores below 0.60 or above 1 are rejected. The suggested kind can be `Instant`, `Temporary` or `LandmarkCandidate`. Automatic observations use only transient storage. For a structure that the user explicitly confirms, supply a fresh ID and a matching measurement to `mapper.ObserveBox(newId, MemoryLayer.Persistent, rawBox, timestampNs)`. Only eligible, confirmed landmarks may enter the palace. Use anonymous per-observation IDs for people.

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

Store exported data only with user consent. A saved route is for rehearsal. A frame ID is not a world anchor. This package contains no native object detector, crowdsourced change feed or cross-session localization. The browser demo has a separate on-device detector, single-frame relative geometry and an optional WebXR depth path.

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
