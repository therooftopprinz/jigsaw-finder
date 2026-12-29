// Runs the vision work: CPU jobs on the worker pool, descriptor matching on the GPU when there is one.
(root => {
  const cores = navigator.hardwareConcurrency || 4;
  // Each thread keeps a few MB of reference data, so go easy only on very small devices.
  const size = Math.max(2, Math.min(navigator.deviceMemory <= 2 ? 4 : 16, cores));
  const pool = new Pool({ size, spawn: () => new Worker('js/worker.js'), inline: Vision.createOps() });
  let gpu = null;
  let pieceSize = 0; // of a typical piece, in reference pixels
  // Matching must not hang on a graphics driver that never answers.
  const gpuReady = Promise.race([
    Matcher.create({ software: root.PIECEFINDER_SOFTWARE_GPU }),
    new Promise(r => setTimeout(r, 6000, null))
  ]).then(m => (gpu = m));

  const Engine = {
    pool,
    ready: gpuReady,
    describe: () =>
      (pool.threaded ? pool.size + ' CPU threads' : '1 CPU thread') + (gpu && !gpu.lost ? ' + WebGPU' : ''),
    run: (op, payload, alive) => pool.run(op, payload, alive),

    // Reference features, one tile per job, then a copy for every thread and the GPU.
    async setReference(im, progress = () => {}) {
      let done = 0;
      const tiles = Vision.tiles(im.width, im.height);
      pieceSize = 0;
      const thumb = pool.run('thumbnail', { im });
      const reliefs = Promise.all(['fine', 'wide', 'coarse'].map(band => pool.run('relief', { im, band })));
      const parts = await Promise.all(
        tiles.map(tile =>
          pool.run('tile', { im: Vision.crop(im, tile.x, tile.y, tile.w, tile.h), tile }).then(f => {
            progress(++done / tiles.length);
            return f;
          })
        )
      );
      const features = Vision.join(parts);
      await gpuReady;
      if (gpu && !gpu.lost) gpu.setReference(features);
      const [fine, wide, coarse] = await reliefs;
      await pool.broadcast('reference', { features, thumb: await thumb, fine, wide, coarse });
      return features.n;
    },

    async nearest(features, alive) {
      if (gpu && !gpu.lost)
        try {
          return await gpu.nearest(features);
        } catch (error) {
          console.warn('GPU matching failed, using the CPU:', error);
          gpu = null;
        }
      return pool.run('nearest', { features }, alive);
    },

    // Place all pieces of one photo. onPose(index, pose or null) fires as results come in, and
    // onCloser(count) when some pieces need a closer look. onSure(links) gets the points that tie the
    // confident ones to the reference, per image, and may end the job by replacing the photo.
    async place(images, onPose, { alive = () => true, onCloser = () => {}, onSure } = {}) {
      const look = async (im, options) => {
        const f = await pool.run('features', { im, ...options }, alive);
        const pairs = f && (await Engine.nearest(f.features, alive));
        if (!pairs) return null;
        const job = { ...f, pairs };
        const found = await pool.run('pose', job, alive);
        return alive() ? { im, job, found, pose: Vision.settle(found) } : null;
      };
      const work = await Promise.all(
        images.map(async (im, i) => {
          let result = await look(im);
          if (result && !result.pose && Vision.hasMore(im)) result = (await look(im, { closer: true })) || result;
          if (result && alive()) onPose(i, result.pose);
          return result;
        })
      );
      if (alive()) await onSure?.(work.map(w => (w?.pose ? w.found.links : null)));
      if (!alive()) return;
      // Pieces of one photo share one scale. Knowing it makes the rest far easier to place.
      const size = im => Math.sqrt(im.width * im.height);
      const middle = list => list.sort((a, b) => a - b)[list.length >> 1];
      const common = Vision.commonScale(work.map(w => w?.found?.exact)) || Vision.sharedScale(work.map(w => w?.pose));
      // Or go by the size of pieces placed before.
      const scale = common || pieceSize / middle(images.map(size));
      if (!scale) return;
      // A placement at another scale is in doubt, unless a lot speaks for it.
      const doubtful = ({ pose: p }) => common && p.n < 12 && Math.abs(Math.log(p.s / common)) > 0.15;
      const left = work.filter(w => w && (!w.pose || doubtful(w)));
      if (left.length) onCloser(left.length);
      await Promise.all(
        left.map(async w => {
          const found = await pool.run('pose', { ...w.job, scale }, alive);
          w.pose = found && Vision.settle(found, scale);
          if (!w.pose) w.pose = await pool.run('closer', { im: w.im, scale }, alive);
          if (alive()) onPose(work.indexOf(w), w.pose);
        })
      );
      const placed = work.filter(w => w?.pose);
      if (alive() && placed.length > 2) pieceSize = middle(placed.map(w => size(w.im) * w.pose.s));
    }
  };
  root.Engine = Engine;
})(globalThis);
