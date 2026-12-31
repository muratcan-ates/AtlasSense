using System.Collections.Generic;
using UnityEngine;
using Point = System.Numerics.Vector3;

namespace AtlasSense.Samples
{
    /// <summary>
    /// Dedicated test scene on the tracked AR camera. Depth is sampled at up to
    /// 10 Hz. Reproject the resulting world points with the current camera every
    /// repaint. A pin is an observation, not a detector or a cross-session anchor.
    /// </summary>
    [DisallowMultipleComponent]
    [RequireComponent(typeof(Camera), typeof(ARDepthMapper), typeof(SpatialScene))]
    public sealed class MotionMap : MonoBehaviour
    {
        private static readonly string[] Labels = { "Giriş", "Merdiven", "Koni", "Çöp kutusu" };
        private const int PinLimit = 12;
        private readonly SurfaceMap map = new SurfaceMap();
        private readonly Point[] visible = new Point[384];
        private readonly Dictionary<string, string> labels = new Dictionary<string, string>();
        private readonly List<string> expired = new List<string>(PinLimit);
        private SpatialEntry[] pins = System.Array.Empty<SpatialEntry>();
        private ARDepthMapper mapper;
        private SpatialScene scene;
        private Camera view;
        private int count, selection;
        private long timestamp;
        private double lastFrame, nextGrid, nextPins;
        private Vector3 previousPosition, previousForward;
        private string status;

        private void OnEnable()
        {
            mapper = GetComponent<ARDepthMapper>();
            scene = GetComponent<SpatialScene>();
            view = GetComponent<Camera>();
            mapper.FrameReady += Capture;
            scene.FrameReset += Clear;
            Clear();
        }

        private void OnDisable()
        {
            if (mapper != null) mapper.FrameReady -= Capture;
            if (scene != null)
            {
                scene.FrameReset -= Clear;
                if (labels.Count > 0) scene.ResetFrame();
            }
            Clear();
        }

        private void Clear()
        {
            map.Clear();
            System.Array.Clear(visible, 0, visible.Length);
            labels.Clear();
            expired.Clear();
            pins = System.Array.Empty<SpatialEntry>();
            count = 0;
            timestamp = 0;
            lastFrame = nextGrid = nextPins = 0;
            status = "Artı işaretini hedefe getir. Telefonu sabit tut.";
        }

        private void Capture(long ns)
        {
            double now = Time.unscaledTimeAsDouble;
            float dt = (float)(now - lastFrame);
            var position = transform.position;
            var forward = transform.forward;
            // Conservative discontinuity limits for this stationary experiment.
            // Use the optical axis so switching portrait/landscape is not a jump.
            if (timestamp != 0 && (dt < 0 || dt > 1 ||
                Vector3.Distance(position, previousPosition) > 0.25f + 3f * dt ||
                Vector3.Angle(forward, previousForward) > 30f + 300f * dt))
            {
                scene.ResetFrame();
                return;
            }
            previousPosition = position;
            previousForward = forward;
            timestamp = ns;
            lastFrame = now;
            if (now < nextGrid) return;
            nextGrid = now + 0.1;
            mapper.IntegrateSurface(map, ns);
            count = map.CopyVisible(scene.FrameId, now, visible);
        }

        private void Update()
        {
            double now = Time.unscaledTimeAsDouble;
            if (timestamp != 0 && now - lastFrame > 1)
            {
                scene.ResetFrame();
                return;
            }
            if (labels.Count > 0 && now >= nextPins) RefreshPins();
        }

        private void RefreshPins()
        {
            // SpatialScene owns layer expiry, so the sample cannot keep stale pins.
            pins = scene.Snapshot();
            expired.Clear();
            foreach (string id in labels.Keys)
            {
                bool found = false;
                foreach (var pin in pins)
                    if (pin.Id == id) { found = true; break; }
                if (!found) expired.Add(id);
            }
            foreach (string id in expired) labels.Remove(id);
            nextPins = Time.unscaledTimeAsDouble + 0.25;
        }

        private bool CanMark()
        {
            double age = Time.unscaledTimeAsDouble - lastFrame;
            return timestamp != 0 && view.isActiveAndEnabled && age >= 0 && age <= 0.12 &&
                labels.Count < PinLimit && Vector3.Distance(transform.position, previousPosition) <= 0.03f &&
                Vector3.Angle(transform.forward, previousForward) <= 2;
        }

        private void Mark()
        {
            // Read the newest paired image, never a later frame after the user
            // has moved the phone. No pending taps carry into another session.
            if (!CanMark()) return;
            var label = Labels[selection];
            var layer = DetectionClassifier.Classify(label, confirmedLandmark: selection < 2);
            string id = System.Guid.NewGuid().ToString("N");
            if (mapper.ObserveOpticalAxis(id, layer, timestamp) != MemoryChange.Added)
            {
                status = "Hedefte geçerli derinlik yok. Tekrar dene.";
                return;
            }
            labels.Add(id, label);
            RefreshPins();
            status = label + " işaretlendi. Telefonu yavaşça döndür.";
        }

        private bool Project(Vector3 world, float scale, out Vector2 pixel)
        {
            Vector3 p = view.WorldToScreenPoint(world);
            pixel = new Vector2(p.x / scale, (Screen.height - p.y) / scale);
            return p.z > view.nearClipPlane && view.pixelRect.Contains(new Vector2(p.x, p.y));
        }

        private static Vector3 World(Point p) => new Vector3(p.X, p.Y, p.Z);

        private static void Dot(Vector2 p, float width, float height) =>
            GUI.DrawTexture(new Rect(p.x - width / 2, p.y - height / 2, width, height), Texture2D.whiteTexture);

        private void Paint(float scale)
        {
            Color prior = GUI.color;
            GUI.color = new Color(0.45f, 1, 0.82f, 0.85f);
            for (int i = 0; i < count; i++)
                if (Project(World(visible[i]), scale, out var spot)) Dot(spot, 3, 3);

            foreach (var pin in pins)
            {
                if (!labels.TryGetValue(pin.Id, out string label)) continue;
                Vector3 world = World(pin.Position);
                if (!Project(world, scale, out var target)) continue;
                bool fixedPoint = pin.Layer == MemoryLayer.Persistent;
                GUI.color = Color.black;
                Dot(target, 12, 12);
                GUI.color = fixedPoint ? Color.cyan : Color.yellow;
                Dot(target, 8, 8);
                GUI.color = prior;
                float meters = Vector3.Distance(transform.position, world);
                string type = fixedPoint ? "Sabit" : "Değişken";
                float x = Mathf.Clamp(target.x - 75, 0, Screen.width / scale - 150);
                GUI.Box(new Rect(x, target.y - 50, 150, 40), $"{label} • {type}\nİşaret {meters:F1} m");
            }

            if (Project(transform.position + transform.forward, scale, out var aim))
            {
                GUI.color = Color.black;
                Dot(aim, 23, 5);
                Dot(aim, 5, 23);
                GUI.color = Color.white;
                Dot(aim, 21, 2);
                Dot(aim, 2, 21);
            }
            GUI.color = prior;
        }

        private void OnGUI()
        {
            var safe = Screen.safeArea;
            float scale = Mathf.Max(1f, Mathf.Min(safe.width, safe.height) / 370f);
            var previous = GUI.matrix;
            bool enabledBefore = GUI.enabled;
            GUIUtility.ScaleAroundPivot(new Vector2(scale, scale), Vector2.zero);
            float width = Mathf.Min(460f, safe.width / scale);
            float x = safe.center.x / scale - width / 2;
            float y = (Screen.height - safe.yMin) / scale - 132;
            var age = Time.unscaledTimeAsDouble - lastFrame;
            bool fresh = timestamp != 0 && age >= 0 && age <= 0.5 && view.isActiveAndEnabled;
            if (fresh && Event.current.type == EventType.Repaint) Paint(scale);
            string info = fresh ? $"{count} yüzey noktası • {labels.Count}/{PinLimit} işaret"
                : "AR takibi ve derinlik bekleniyor. İzinleri kontrol et.";
            GUI.Box(new Rect(x, (Screen.height - safe.yMax) / scale, width, 42),
                "Deney • Yürürken kullanma. İşaretler eski olabilir.\n" + info);
            bool canMark = CanMark();
            string tip = labels.Count >= PinLimit ? "İşaret sınırına ulaştın." :
                fresh && !canMark ? "İşaretlemek için telefonu sabit tut." : status;
            GUI.Box(new Rect(x, y, width, 132), "");
            GUI.Box(new Rect(x, y, width, 28), tip);
            selection = GUI.SelectionGrid(new Rect(x + 4, y + 30, width - 8, 46), selection, Labels, 4);
            GUI.enabled = enabledBefore && canMark;
            string title = selection < 2 ? "Sabit olarak onayla" : "Değişken olarak işaretle";
            if (GUI.Button(new Rect(x + 4, y + 80, width - 114, 46), title)) Mark();
            GUI.enabled = enabledBefore;
            if (GUI.Button(new Rect(x + width - 106, y + 80, 102, 46), "Haritayı sil")) scene.ResetFrame();
            GUI.matrix = previous;
        }
    }
}
