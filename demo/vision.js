// Download code and model weights only on request. No camera frame goes to an API.
// Both model snapshots are Apache-2.0. Fetching pinned revisions also stabilizes cache keys.
const MODULE = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.6/dist/transformers.min.js';
const DETECTOR = 'Xenova/yolos-tiny';
const DEPTH = 'onnx-community/depth-anything-v2-small';

const clamp = n => Math.max(0, Math.min(1, n));

function overlap([x, y, w, h], [a, b, c, d]) {
  const width = Math.max(0, Math.min(x + w, a + c) - Math.max(x, a));
  const height = Math.max(0, Math.min(y + h, b + d) - Math.max(y, b));
  const intersection = width * height;
  return intersection / (w * h + c * d - intersection);
}

// Take the median of a sparse grid inside the middle half of the box. This avoids
// sampling the background at the edges or depending on a single noisy pixel.
function estimate(box, map) {
  if (!map) return null;
  const { data, width, height } = map;
  const [x, y, w, h] = box;
  const samples = [];
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) {
      const col = Math.min(width - 1, Math.floor((x + w * (0.25 + i / 8)) * width));
      const row = Math.min(height - 1, Math.floor((y + h * (0.25 + j / 8)) * height));
      samples.push(data[row * width + col]);
    }
  }
  samples.sort((a, b) => a - b);
  return samples[12] / 255;
}

// Transformers.js supplies a single-channel, frame-normalized inverse depth image.
// A constant image contains no usable ordering. Preserve null instead of guessing.
function usable(map) {
  return map && Number.isInteger(map.width) && map.width > 0 && Number.isInteger(map.height) && map.height > 0 &&
    (map.data instanceof Uint8Array || map.data instanceof Uint8ClampedArray) &&
    map.data.length === map.width * map.height && map.data.some(v => v !== map.data[0]);
}

export function sampleDepth(map, u, v) {
  if (!usable(map) || !Number.isFinite(u) || !Number.isFinite(v) ||
      u < 0 || u > 1 || v < 0 || v > 1) return null;
  const x = clamp(u - 0.02), y = clamp(v - 0.02);
  return estimate([x, y, clamp(u + 0.02) - x, clamp(v + 0.02) - y], map);
}

export function formatDetections(predictions, map = null) {
  if (!usable(map)) map = null;
  const detections = [];
  for (const { label, score, box } of predictions) {
    if (!label || label === 'N/A' || !Number.isFinite(score) || score < 0 || score > 1 || !box) continue;
    const { xmin, ymin, xmax, ymax } = box;
    if (![xmin, ymin, xmax, ymax].every(Number.isFinite)) continue;
    const x = clamp(xmin), y = clamp(ymin);
    const w = clamp(xmax) - x, h = clamp(ymax) - y;
    if (w <= 0 || h <= 0) continue;
    const bounds = [x, y, w, h];
    detections.push({ label, score, box: bounds, depth: estimate(bounds, map) });
  }
  // YOLOS sometimes returns several overlapping queries for the same object.
  // Suppress duplicates before tracking to avoid announcing an object twice.
  const unique = [];
  for (const candidate of detections.sort((a, b) => b.score - a.score)) {
    if (!unique.some(d => d.label === candidate.label && overlap(d.box, candidate.box) > 0.7)) {
      unique.push(candidate);
    }
  }
  return unique;
}

/**
 * Load the local inference engine. Browser Cache Storage may retain weights.
 * detect(canvas) snapshots the pixels once. Only one call may be active at a time.
 * Depth is comparable within that frame only (1 = nearer). It is never a distance.
 */
export async function runtime(onProgress) {
  onProgress('Görüntü işleme motoru yükleniyor…');
  const { env, pipeline, RawImage, AutoModel, Tensor } = await import(MODULE);
  env.allowLocalModels = false;
  env.backends.onnx.wasm.numThreads = 1;
  // Keep controls and screen-reader updates responsive during CPU inference.
  env.backends.onnx.wasm.proxy = typeof Worker !== 'undefined';
  const options = { device: 'wasm', dtype: 'q8' };
  return {pipeline, RawImage, AutoModel, Tensor, options};
}

async function depthModel(pipeline, options, size) {
  const model = await pipeline('depth-estimation', DEPTH, {
    ...options, revision: '4472b7362082ad9968fee890ca0f1e5aca36b93d',
  });
  model.processor.image_processor.size = { width: size, height: size };
  return model;
}

// Optional ordinary-camera path. Return only relative values associated with
// the supplied frame's detector boxes. No depth map is kept across frames.
export async function loadRelativeDepth(onProgress = () => {}) {
  const {pipeline,RawImage,options} = await runtime(onProgress);
  onProgress('Göreli derinlik modeli yükleniyor…');
  const model = await depthModel(pipeline,options,154);
  return {
    async attach(canvas,detections) {
      if (!detections.length) return [];
      const result = await model(RawImage.fromCanvas(canvas));
      try {
        if (!usable(result.depth)) return detections;
        return detections.map(d => ({...d,depth:estimate(d.box,result.depth)}));
      } finally { result.predicted_depth.dispose(); }
    },
    dispose: () => model.dispose()
  };
}

export async function loadVision(onProgress = () => {}, {detectorOnly=false} = {}) {
  const {pipeline,RawImage,options} = await runtime(onProgress);
  onProgress('Nesne tanıma modeli yükleniyor…');
  const detector = await pipeline('object-detection', DETECTOR, {
    ...options, revision: '4c9a10a995f309a4183e74e0f5e9963418e7462d',
  });
  // Limit attention memory on phones. Both models support dynamic input shapes.
  detector.processor.image_processor.size = detectorOnly
    ? { shortest_edge: 224, longest_edge: 320 }
    : { shortest_edge: 384, longest_edge: 640 };
  let depth = null;
  let lastFrame = null;
  let generation = 0;
  function clearFrame() {
    lastFrame = null;
    generation++;
  }
  let active = null;
  let closed = false;
  const fallback = () => onProgress('Derinlik kullanılamıyor. Yalnızca görüntüdeki konumlar gösterilecek.');
  if (!detectorOnly) {
    onProgress('Göreli derinlik modeli yükleniyor…');
    try {
      depth = await depthModel(pipeline,options,252);
    } catch { fallback(); }
  }

  async function infer(canvas) {
    clearFrame();
    const index = generation;
    const image = RawImage.fromCanvas(canvas);
    const predictions = await detector(image, { percentage: true, threshold: 0.5 });
    let map = null;
    if (depth && index === generation) {
      try {
        const result = await depth(image);
        map = result.depth;
        result.predicted_depth.dispose();
      } catch {
        await depth.dispose();
        depth = null;
        fallback();
      }
    }
    // A discarded frame can finish after the user has cleared the view.
    if (index !== generation) return [];
    lastFrame = usable(map) ? map : null;
    return formatDetections(predictions, lastFrame);
  }

  return {
    name: 'YOLOS Tiny',
    get hasDepth() { return Boolean(depth) && !closed; },
    depthAt(u, v) { return sampleDepth(lastFrame, u, v); },
    clearFrame,
    async detect(canvas) {
      if (closed) throw new Error('Görüntü motoru kapatıldı.');
      if (active) throw new Error('Önceki görüntü henüz işleniyor.');
      active = infer(canvas);
      try { return await active; }
      finally { active = null; }
    },
    async dispose() {
      if (closed) return;
      closed = true;
      clearFrame();
      // The caller of detect receives any inference error.
      await active?.catch(() => {});
      await Promise.all([detector.dispose(), depth?.dispose()]);
    },
  };
}
