// The jobs a worker can run. The page runs the same table itself when workers are unavailable,
// for example when index.html is opened straight from disk.
(root => {
  const V = root.Vision;
  const DETAIL = 300; // longest side of a piece while matching
  const CLOSER = 900; // for a second try, as joined parts need more

  function createOps() {
    let reference = null; // {features, thumb, fine, wide, coarse}
    const search = (im, features, pairs, k, scale) => {
      const p = V.pose(im, features, reference.features, pairs, reference.thumb, scale ? scale / k : 0);
      if (!p) return null;
      for (let i = 0; i < p.links.length; i++) if (i % 4 < 2) p.links[i] /= k;
      // How well do the details fit there?
      const exact = reference.fine && V.checker(V.sums(im), reference, p.s)(p);
      return { ...p, s: p.s * k, fine: exact ? exact.fine : 0, exact: exact && { ...exact, s: exact.s * k } };
    };
    return {
      ping: () => true,
      tile: ({ im, tile }) => V.siftTile(im, tile),
      thumbnail: ({ im }) => V.thumbnail(im),
      relief: ({ im, band }) => V.relief(im, band),
      reference(value) {
        reference = value;
        return true;
      },
      corners: ({ im, support }) => V.corners(im, support),
      rectify: ({ im, quad, ratio }) => V.rectify(im, quad, ratio || V.aspect(im, quad)),
      // Photo of loose pieces: level it, no questions asked.
      prepare({ im, separation }) {
        const view = V.straighten(im, separation);
        const image =
          view.how === 'none' && Math.max(im.width, im.height) <= 1900 ? im : V.rectify(im, view.quad, view.ratio);
        return { ...view, image };
      },
      align: ({ view, parts }) => V.align(view, parts),
      segment: ({ im, separation }) => V.segment(im, separation),
      features({ im, closer }) {
        const small = V.reduce(im, closer ? CLOSER : DETAIL);
        return { features: V.features(small.im), im: small.im, k: small.k };
      },
      nearest: ({ features }) => V.nearest(features, reference.features),
      closer({ im, scale }) {
        const small = V.reduce(im, CLOSER);
        const p = V.closer(small.im, reference, scale / small.k);
        return p && { ...p, s: p.s * small.k };
      },
      body: ({ im }) => V.body(im),
      cut: ({ placed }) => V.cut(placed),
      slot({ im, scale, known, taken }) {
        const small = V.reduce(im, CLOSER);
        const { pose, spots } = V.slot(small.im, reference, known, scale / small.k, taken);
        const back = p => p && { ...p, s: p.s * small.k };
        return { pose: back(pose), spots: spots.map(back) };
      },
      pose: ({ im, features, pairs, k, scale }) => search(im, features, pairs, k, scale)
    };
  }

  // Typed array memory that can move to the other thread instead of being copied.
  function buffers(value, found = new Set()) {
    if (ArrayBuffer.isView(value)) found.add(value.buffer);
    else if (value && typeof value === 'object') for (const v of Object.values(value)) buffers(v, found);
    return [...found];
  }

  // Is there more to see in a piece than the first try used?
  V.hasMore = im => Math.max(im.width, im.height) > DETAIL * 1.3;
  V.createOps = createOps;
  V.buffers = buffers;
})(globalThis);
