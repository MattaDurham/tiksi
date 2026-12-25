// GLTFLoader normally starts all embedded atlases together. Limit the live decode
// to one per parser, including the resize, before it can start the next one.
// Exchange callers omit the display limit and keep the original dimensions.
import { shrunkSize } from './render-quality.js';

export function atlasLimit(side, count) {
  if (!(side > 0)) return 0;
  // RGBA before mipmaps, per displayed model. Leave room for geometry,
  // the framebuffer, the next decode and other visible layers.
  const pixels = (side <= 2048 ? 18 : 96) * 1024 * 1024;
  return Math.max(1, Math.min(side, Math.floor(Math.sqrt(pixels / Math.max(1, count)))));
}

export function resizePicture(image, size) {
  const small = document.createElement('canvas');
  small.width = size.width;
  small.height = size.height;
  const ctx = small.getContext('2d');
  if (!ctx) throw new Error('Insufficient memory for model textures');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, size.width, size.height);
  return small;
}

// Three caches sources and clones the texture for a second sampler. Mutate the
// shared Source before the clone resolves, and release each original bitmap once.
export function queueModelImages(parser, limit, resize = resizePicture) {
  const load = parser.loadImageSource.bind(parser);
  const stats = { limit: atlasLimit(limit, parser.json.images?.length || 0), reduced: 0, error: null };
  let pending = Promise.resolve();
  parser.loadImageSource = (index, loader) => {
    const job = pending.then(async () => {
      if (stats.error) throw stats.error;
      const t = await load(index, loader);
      if (!stats.limit || t.isCompressedTexture || t.isDataTexture || !t.image) return t;
      const image = t.image;
      const size = shrunkSize(image.width, image.height, stats.limit);
      if (!size) return t;
      try {
        t.image = resize(image, size);
        t.needsUpdate = true;
        stats.reduced++;
      } catch (error) {
        // GLTFLoader treats a failed texture as optional. Report allocation
        // failure to the app instead of quietly showing an untextured model.
        stats.error = error;
        throw error;
      } finally {
        image.close?.();
      }
      return t;
    });
    // A missing optional image must not block unrelated images.
    pending = job.catch(() => {});
    return job;
  };
  return stats;
}
