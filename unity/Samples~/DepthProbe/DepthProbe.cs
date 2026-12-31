using UnityEngine;

namespace AtlasSense.Samples
{
    // Add to the tracked XR camera. Each press is an independent, manually labelled
    // point. Nothing is written to disk. Use a dedicated test scene while stationary.
    [RequireComponent(typeof(ARDepthMapper), typeof(SpatialScene))]
    public sealed class DepthProbe : MonoBehaviour
    {
        private static readonly string[] Labels = { "Yaya", "Koni", "Bina girişi" };
        private static readonly Rect RawCenter = new Rect(0.4f, 0.4f, 0.2f, 0.2f);
        private ARDepthMapper mapper;
        private SpatialScene scene;
        private int selected;
        private string pendingId, status;
        private double deadline;
        private Vector2 scroll;

        private void OnEnable()
        {
            mapper = GetComponent<ARDepthMapper>();
            scene = GetComponent<SpatialScene>();
            mapper.FrameReady += Sample;
            scene.Observation += ShowResult;
            scene.FrameReset += ResetProbe;
            status = "Ölçüm için etiket seç ve telefonu sabit tut.";
        }

        private void OnDisable()
        {
            if (mapper != null) mapper.FrameReady -= Sample;
            if (scene != null)
            {
                scene.Observation -= ShowResult;
                scene.FrameReset -= ResetProbe;
            }
            pendingId = null;
        }

        private void ResetProbe()
        {
            pendingId = null;
            status = "Referans değişti. Takip sağlanınca yeniden ölç.";
        }

        private void Update()
        {
            if (pendingId == null || Time.unscaledTimeAsDouble < deadline) return;
            pendingId = null;
            status = "Geçerli ölçüm alınamadı. Kamera iznini, AR takibini ve derinlik desteğini kontrol et.";
        }

        private void Sample(long timestampNs)
        {
            if (pendingId == null || Time.unscaledTimeAsDouble >= deadline) return;
            var layer = DetectionClassifier.Classify(Labels[selected], confirmedLandmark: selected == 2);
            // Rejected depth can be retried until the deadline. Successful observations
            // invoke ShowResult synchronously, preserving the camera pose for this frame.
            mapper.ObserveBox(pendingId, layer, RawCenter, timestampNs);
        }

        private void ShowResult(SpatialEntry entry, MemoryChange change)
        {
            if (entry.Id != pendingId) return;
            pendingId = null;
            var p = entry.Position;
            var local = transform.InverseTransformPoint(new Vector3(p.X, p.Y, p.Z));
            float yaw = Mathf.Atan2(local.x, local.z) * Mathf.Rad2Deg;
            float elevation = Mathf.Atan2(local.y, new Vector2(local.x, local.z).magnitude) * Mathf.Rad2Deg;
            string layer = entry.Layer == MemoryLayer.Instant ? "Anlık" :
                entry.Layer == MemoryLayer.Temporary ? "Geçici" : "Kalıcı";
            status = $"Son ölçüm • {Labels[selected]} • {layer}\n" +
                     $"Yerel harita (m)   X {p.X:F2}   Y {p.Y:F2}   Z {p.Z:F2}\n" +
                     $"Kamera uzaklığı {local.magnitude:F2} m\n" +
                     $"Yatay {yaw:F1}° (+ sağ)   Dikey {elevation:F1}° (+ yukarı)";
        }

        private void OnGUI()
        {
            var safe = Screen.safeArea;
            float scale = Mathf.Max(1f, Mathf.Min(safe.width, safe.height) / 370f);
            var previous = GUI.matrix;
            GUIUtility.ScaleAroundPivot(new Vector2(scale, scale), Vector2.zero);
            float width = Mathf.Min(450f, safe.width / scale);
            var area = new Rect(safe.xMin / scale, (Screen.height - safe.yMax) / scale,
                width, Mathf.Min(270f, safe.height / scale));
            GUILayout.BeginArea(area, GUI.skin.box);
            scroll = GUILayout.BeginScrollView(scroll);
            GUILayout.Label("Sabit durarak dene. Etiketi sen seçiyorsun. Yön bulmak için kullanma.");
            GUILayout.Label("Hedef, ham görüntünün ortasıdır. Ekran merkezi ve optik merkez farklı olabilir.");
            bool enabledBefore = GUI.enabled;
            GUI.enabled = enabledBefore && pendingId == null;
            selected = GUILayout.SelectionGrid(selected, Labels, 3, GUILayout.MinHeight(44));
            if (GUILayout.Button("Merkezdeki noktayı ölç", GUILayout.MinHeight(44)))
            {
                pendingId = System.Guid.NewGuid().ToString("N");
                deadline = Time.unscaledTimeAsDouble + 3;
                status = "Uygun derinlik karesi bekleniyor…";
            }
            GUI.enabled = enabledBefore;
            GUILayout.Label(status);
            GUILayout.EndScrollView();
            GUILayout.EndArea();
            GUI.matrix = previous;
        }
    }
}
