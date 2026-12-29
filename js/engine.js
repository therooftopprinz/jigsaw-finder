// Runs the vision work: CPU jobs on the worker pool, descriptor matching on the GPU when there is one.
(root => {
  const cores = navigator.hardwareConcurrency || 4;
  // Each thread keeps a few MB of reference data, so go easy only on very small devices.
  const size = Math.max(2, Math.min(navigator.deviceMemory <= 2 ? 4 : 16, cores));
  const pool = new Pool({ size, spawn: () => new Worker('js/worker.js'), inline: Vision.createOps() });
  let gpu = null;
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
      const thumb = pool.run('thumbnail', { im });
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
      await pool.broadcast('reference', { features, thumb: await thumb });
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

    // Place all pieces of one photo. onPose(index, pose or null) fires as results come in.
    async place(images, onPose, alive = () => true) {
      const look = async (im, options) => {
        const f = await pool.run('features', { im, ...options }, alive);
        const pairs = f && (await Engine.nearest(f.features, alive));
        if (!pairs) return null;
        const job = { ...f, pairs };
        const found = await pool.run('pose', job, alive);
        if (!alive()) return null;
        return { job, pose: Vision.accept(found) };
      };
      const work = await Promise.all(
        images.map(async (im, i) => {
          let result = await look(im);
          if (result && !result.pose && Vision.hasMore(im)) result = (await look(im, { closer: true })) || result;
          if (result && alive()) onPose(i, result.pose);
          return result;
        })
      );
      if (!alive()) return;
      // Second look, now that the confident pieces have revealed the scale of the shot.
      const scale = Vision.sharedScale(work.map(w => w?.pose));
      if (!scale) return;
      await Promise.all(
        work.map(async (w, i) => {
          if (!w || (w.pose && Math.abs(Math.log(w.pose.s / scale)) < 0.15)) return;
          const found = await pool.run('pose', { ...w.job, scale }, alive);
          if (alive()) onPose(i, Vision.accept(found, scale));
        })
      );
    }
  };
  root.Engine = Engine;
})(globalThis);
