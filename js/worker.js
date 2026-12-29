// One thread of the pool. See pool.js for the other end.
importScripts(
  'vision/sift.js',
  'vision/locate.js',
  'vision/closer.js',
  'vision/grid.js',
  'vision/segment.js',
  'vision/plane.js',
  'vision/ops.js'
);
const ops = Vision.createOps();
self.onmessage = ({ data: { id, op, payload } }) => {
  try {
    const result = ops[op](payload);
    self.postMessage({ id, result }, op === 'reference' ? [] : Vision.buffers(result));
  } catch (error) {
    self.postMessage({ id, error: String(error?.stack || error) });
  }
};
