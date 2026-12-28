// Regression test for square clipping around sky stars: the production starLayer
// shader must be continuous across its cell boundaries.
import assert from 'node:assert/strict';
import test from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, startStaticServer, waitFor } from './cdp.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'web');

test('sky star halos do not clip at cell boundaries', async () => {
  const server = await startStaticServer(WEB);
  const session = await launchChrome({ width: 640, height: 360 });
  try {
    await session.cdp.send('Page.navigate', { url: `${server.url}/index.html?mode=standalone&hint=0` });
    await waitFor('engine ready', () => session.cdp.evaluate("document.body.dataset.ready === 'true' && !!window.__engine"), { timeoutMs: 25000 });
    const result = await session.cdp.evaluate(`(() => {
      const engine = window.__engine;
      const gl0 = engine.gl;
      const fsSource = gl0.getAttachedShaders(engine.sky.prog)
        .map((s) => gl0.getShaderSource(s))
        .find((s) => s.includes('starLayer'));
      const start = fsSource.indexOf('float hash12');
      const end = fsSource.indexOf('vec2 auroraDetail');
      if (start < 0 || end < 0) return { error: 'could not locate star functions in sky shader' };
      const starFns = fsSource.slice(start, end);
      const width = 1440, height = 960, cells = 12, rows = 8;
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false });
      if (!gl) return { error: 'no webgl2 for test canvas' };
      const compile = (type, src) => {
        const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'shader compile failed');
        return sh;
      };
      const out = [];
      for (const [scale, sizeMul] of [[24, 1.70], [43, 1.15], [73, 0.95], [112, 0.85]]) {
        const vs = compile(gl.VERTEX_SHADER, '#version 300 es\\nprecision highp float;\\nout vec2 vUv;\\nvoid main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));vUv=p;gl_Position=vec4(p*2.0-1.0,0.0,1.0);}');
        const fs = compile(gl.FRAGMENT_SHADER, '#version 300 es\\nprecision highp float;\\nin vec2 vUv;\\nout vec4 outColor;\\nuniform vec2 uTwinkle;\\n' +
          starFns + '\\nvoid main(){vec2 p=vUv*vec2(' + cells + '.0,' + rows + '.0)/' + scale.toFixed(1) + ';vec3 c=starLayer(p,' + scale.toFixed(1) + ',1.0,0.0,' + sizeMul.toFixed(2) + ');outColor=vec4(c,1.0);}');
        const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link failed');
        gl.viewport(0, 0, width, height); gl.useProgram(prog); gl.drawArrays(gl.TRIANGLES, 0, 3);
        const px = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const diff = (x1, y1, x2, y2) => {
          let m = 0;
          for (let c = 0; c < 3; c++) {
            const i = (y1 * width + x1) * 4 + c, j = (y2 * width + x2) * 4 + c;
            m = Math.max(m, Math.abs(px[i] - px[j]));
          }
          return m;
        };
        let maxStep = 0, overThreshold = 0, steps = 0;
        for (let k = 1; k < cells; k++) {
          const bx = k * (width / cells);
          for (let y = 0; y < height; y++) { const d = diff(bx - 1, y, bx, y); maxStep = Math.max(maxStep, d); steps++; if (d > 8) overThreshold++; }
        }
        for (let k = 1; k < rows; k++) {
          const by = k * (height / rows);
          for (let x = 0; x < width; x++) { const d = diff(x, by - 1, x, by); maxStep = Math.max(maxStep, d); steps++; if (d > 8) overThreshold++; }
        }
        out.push({ scale, sizeMul, maxStep, overThreshold, steps });
      }
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return { out };
    })()`);
    assert.ok(!result.error, result.error || '');
    for (const r of result.out) {
      assert.ok(r.maxStep <= 8, `star layer scale ${r.scale}: hard ${r.maxStep}/255 jump at a cell boundary (${r.overThreshold}/${r.steps} edges > 8)`);
    }
  } finally {
    await session.close();
    await server.close();
  }
});
