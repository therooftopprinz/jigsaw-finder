// Descriptor matching on WebGPU: every piece feature against every reference feature at once.
// It is the heaviest step by far. Returns exactly what Vision.nearest returns.
(root => {
  const BATCH = 256;
  const shader = /* wgsl */ `
    struct Range { first: u32, queries: u32, refs: u32, pad: u32 }
    @group(0) @binding(0) var<storage, read> refs: array<vec4<u32>>;
    @group(0) @binding(1) var<storage, read> queries: array<vec4<u32>>;
    @group(0) @binding(2) var<storage, read_write> result: array<vec4<u32>>;
    @group(0) @binding(3) var<uniform> range: Range;

    fn bytes(v: u32) -> vec4<i32> {
      return vec4<i32>(vec4<u32>(v & 255u, (v >> 8u) & 255u, (v >> 16u) & 255u, v >> 24u));
    }
    fn part(a: u32, b: u32) -> u32 {
      let d = bytes(a) - bytes(b);
      return u32(dot(d, d));
    }

    @compute @workgroup_size(32)
    fn main(@builtin(global_invocation_id) id: vec3<u32>) {
      let q = range.first + id.x;
      if (q >= range.queries) { return; }
      var query: array<vec4<u32>, 8>;
      for (var k = 0u; k < 8u; k++) { query[k] = queries[q * 8u + k]; }
      var first = 1048576u;
      var second = 1048576u;
      var best = 4294967295u;
      for (var r = 0u; r < range.refs; r++) {
        var sum = 0u;
        for (var k = 0u; k < 8u; k++) {
          let a = query[k];
          let b = refs[r * 8u + k];
          sum += part(a.x, b.x) + part(a.y, b.y) + part(a.z, b.z) + part(a.w, b.w);
          if (sum >= second) { break; }
        }
        if (sum < first) { second = first; first = sum; best = r; }
        else if (sum < second) { second = sum; }
      }
      result[q] = vec4<u32>(best, first, second, 0u);
    }`;

  class Matcher {
    static async create({ software = false } = {}) {
      try {
        const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
        // A software adapter is slower than the worker pool.
        const info = adapter?.info;
        if (
          !adapter ||
          (!software && (info?.isFallbackAdapter || adapter.isFallbackAdapter || info?.architecture === 'swiftshader'))
        )
          return null;
        const device = await adapter.requestDevice();
        const matcher = new Matcher(device);
        await matcher.build();
        return (await matcher.check()) ? matcher : null;
      } catch (error) {
        console.warn('WebGPU unavailable:', error);
        return null;
      }
    }

    constructor(device) {
      this.device = device;
      this.lost = false;
      device.lost.then(() => (this.lost = true));
    }

    async build() {
      const module = this.device.createShaderModule({ code: shader });
      this.pipeline = await this.device.createComputePipelineAsync({
        layout: 'auto',
        compute: { module, entryPoint: 'main' }
      });
    }

    buffer(size, usage, data) {
      const b = this.device.createBuffer({ size: Math.max(16, size), usage });
      if (data) this.device.queue.writeBuffer(b, 0, data);
      return b;
    }

    setReference(features) {
      this.refs?.destroy();
      this.refs = this.buffer(
        features.desc.byteLength,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        features.desc
      );
      this.count = features.n;
    }

    async nearest(features) {
      const out = new Float32Array(features.n * 3);
      if (!features.n) return out;
      if (this.lost) throw Error('GPU lost');
      const { device } = this;
      const size = features.n * 16;
      const queries = this.buffer(
        features.desc.byteLength,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        features.desc
      );
      const result = this.buffer(size, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const read = this.buffer(size, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
      const temporary = [queries, result, read];
      try {
        // Short submissions keep phone screens responsive and within driver time limits.
        for (let first = 0; first < features.n; first += BATCH) {
          const range = this.buffer(
            16,
            GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            new Uint32Array([first, Math.min(features.n, first + BATCH), this.count, 0])
          );
          temporary.push(range);
          const encoder = device.createCommandEncoder();
          const pass = encoder.beginComputePass();
          pass.setPipeline(this.pipeline);
          pass.setBindGroup(
            0,
            device.createBindGroup({
              layout: this.pipeline.getBindGroupLayout(0),
              entries: [this.refs, queries, result, range].map((buffer, binding) => ({ binding, resource: { buffer } }))
            })
          );
          pass.dispatchWorkgroups(Math.ceil(Math.min(BATCH, features.n - first) / 32));
          pass.end();
          if (first + BATCH >= features.n) encoder.copyBufferToBuffer(result, 0, read, 0, size);
          device.queue.submit([encoder.finish()]);
        }
        await read.mapAsync(GPUMapMode.READ);
        const values = new Uint32Array(read.getMappedRange());
        for (let i = 0; i < features.n; i++) {
          out[i * 3] = values[i * 4] === 0xffffffff ? -1 : values[i * 4];
          out[i * 3 + 1] = values[i * 4 + 1] / 262144;
          out[i * 3 + 2] = values[i * 4 + 2] / 262144;
        }
        return out;
      } finally {
        for (const b of temporary) b.destroy();
      }
    }

    // Some mobile drivers compute wrong answers without complaining. Compare against the CPU first.
    async check() {
      let seed = 1;
      const make = n => ({
        n,
        desc: Uint8Array.from({ length: n * 128 }, () => (seed = (seed * 16807) % 2147483647) % 90)
      });
      const refs = make(300);
      const queries = make(40);
      this.setReference(refs);
      const gpu = await this.nearest(queries);
      const cpu = Vision.nearest(queries, refs);
      return gpu.every((v, i) => v === cpu[i]);
    }
  }
  root.Matcher = Matcher;
})(globalThis);
