using UnityEngine;
using Point = System.Numerics.Vector3;

namespace AtlasSense.Samples
{
    // Attach to an empty GameObject. Both observations share one simulated coordinate frame.
    public sealed class PalaceLab : MonoBehaviour
    {
        private const string Frame = "demo-square";
        private static readonly (string Id, string Label, string Memo, Point Position)[] Stops =
        {
            ("building", "Bina girişi", "Mermer kemer", new Point(0, 0, 1)),
            ("corner", "Bina köşesi", "Birleşen iki tuğla duvar", new Point(0, 0, 5)),
            ("metro", "Metro girişi", "Kart geçiş turnikeleri", new Point(3, 0, 5))
        };

        private SpatialMemory memory;
        private PalaceReview review;
        private PalaceDifference[] differences;
        private MemoryPalace palace;
        private PalaceLocus[] order;
        private Vector2 scroll;
        private int step;
        private bool reverse, revealed;

        private void StartReview()
        {
            // Each rehearsal starts a fresh clock. Never reuse the second view as a baseline.
            memory = new SpatialMemory();
            palace = new MemoryPalace("Meydan", Frame);
            memory.Observe("track-1", DetectionClassifier.Classify("Yaya"), new Point(-1, 0, 2), 0);
            memory.Observe("cone", DetectionClassifier.Classify("Koni"), new Point(1, -1, 2), 0);
            foreach (var stop in Stops) Remember(stop.Id, stop.Label, stop.Memo, stop.Position);
            review = new PalaceReview(palace, Frame, memory.Export(0), 0);
            differences = null;
            BeginExercise(false);
        }

        private void CompareViews()
        {
            memory.Observe("cone", DetectionClassifier.Classify("Koni"), new Point(-1, -1, 2), 1);
            memory.Observe("barrier", DetectionClassifier.Classify("Bariyer"), new Point(3, -1, 4), 1);
            if (!review.TryCompare(Frame, memory.Export(1), 1, out differences))
                differences = null;
        }

        private void DrawReview()
        {
            GUILayout.Space(12);
            if (differences == null)
            {
                if (GUILayout.Button("İkinci gözlemi karşılaştır", GUILayout.MinHeight(44)))
                    CompareViews();
                return;
            }

            GUILayout.Label("İkinci gözlem • Durakların çevresinde neler değişti?");
            foreach (var change in differences)
            {
                var stop = System.Array.Find(Stops, s => s.Id == change.LocusId);
                string item = change.TrackId == "cone" ? "Koni" : "Bariyer";
                string action = change.Kind == PalaceChange.TemporaryMoved ? "yer değiştirdi" : "ilk kez görüldü";
                GUILayout.Label($"{stop.Label} • {item} {action}.");
            }
            GUILayout.Label("Kayıtlı durakların sırası korunuyor.");
        }

        private void Remember(string id, string label, string memo, Point position)
        {
            var layer = DetectionClassifier.Classify(label, confirmedLandmark: true);
            memory.Observe(id, layer, position, 0);
            if (memory.TryGet(id, 0, out var entry)) palace.Add(Frame, entry, label, memo);
        }

        private void BeginExercise(bool backwards)
        {
            reverse = backwards;
            order = palace.Recall(reverse);
            step = 0;
            revealed = false;
        }

        private void OnGUI()
        {
            float width = Mathf.Min(540, Screen.width - 24);
            GUILayout.BeginArea(new Rect((Screen.width - width) / 2, 12, width, Screen.height - 24), GUI.skin.box);
            scroll = GUILayout.BeginScrollView(scroll);
            GUILayout.Label("AtlasSense • Hafıza sarayı");
            GUILayout.Label("Meydan simülasyonu • Kamera verisi kullanılmıyor");
            GUILayout.Space(12);
            if (palace == null) DrawPreview();
            else DrawExercise();
            GUILayout.EndScrollView();
            GUILayout.EndArea();
        }

        private void DrawPreview()
        {
            GUILayout.Label("İlk gözlem");
            GUILayout.Label("Anlık • Yaya soldan geçiyor.");
            GUILayout.Label("Değişken • Bina girişinin sağında bir koni var.");
            GUILayout.Label("Kalıcı • Meydandaki üç durağı sırasıyla öğren.");
            GUILayout.Space(12);
            for (int i = 0; i < Stops.Length; i++)
                GUILayout.Label($"{i + 1}. {Stops[i].Label} — {Stops[i].Memo}");
            GUILayout.Space(12);
            if (GUILayout.Button("Üç durağı onayla ve çalış", GUILayout.MinHeight(44))) StartReview();
        }

        private void DrawExercise()
        {
            var current = order[step];
            string direction = reverse ? "Dönüş" : "Gidiş";
            GUILayout.Label($"{direction} • Durak {step + 1} / {order.Length}");
            GUILayout.Label("Hangi duraktasın?");
            GUILayout.Label("İpucu • " + current.Memo);
            if (revealed)
            {
                GUILayout.Label("Yanıt • " + current.Label);
                if (GUILayout.Button(step + 1 == order.Length ? "Baştan çalış" : "Sonraki durak", GUILayout.MinHeight(44)))
                {
                    step = (step + 1) % order.Length;
                    revealed = false;
                }
            }
            else if (GUILayout.Button("Yanıtı göster", GUILayout.MinHeight(44))) revealed = true;

            if (GUILayout.Button(reverse ? "Gidiş sırasını çalış" : "Dönüş sırasını çalış", GUILayout.MinHeight(44)))
                BeginExercise(!reverse);
            DrawReview();
            if (GUILayout.Button("Durakları tekrar incele", GUILayout.MinHeight(44))) palace = null;
        }
    }
}
