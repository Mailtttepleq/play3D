/* 3D 场景渲染器：无外部依赖，WebGL1，程序化材质 + 2D 立绘公告板 */
(function (global) {
  'use strict';

  function mat4() { return new Float32Array(16); }
  function identity(m) {
    m[0] = 1; m[1] = 0; m[2] = 0; m[3] = 0;
    m[4] = 0; m[5] = 1; m[6] = 0; m[7] = 0;
    m[8] = 0; m[9] = 0; m[10] = 1; m[11] = 0;
    m[12] = 0; m[13] = 0; m[14] = 0; m[15] = 1;
    return m;
  }
  function perspective(out, fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    out.fill(0);
    out[0] = f / aspect; out[5] = f; out[10] = (far + near) * nf;
    out[11] = -1; out[14] = 2 * far * near * nf;
    return out;
  }
  function mul(out, a, b) {
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] +
          a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }
  function lookAt(out, eye, center, up) {
    let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
    let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
  }
  function compose(out, pos, yaw, scale, billboardRight, billboardUp) {
    identity(out);
    if (billboardRight) {
      out[0] = billboardRight[0]; out[1] = billboardRight[1]; out[2] = billboardRight[2];
      out[4] = billboardUp[0]; out[5] = billboardUp[1]; out[6] = billboardUp[2];
    } else {
      const c = Math.cos(yaw || 0), s = Math.sin(yaw || 0);
      out[0] = c; out[2] = -s;
      out[8] = s; out[10] = c;
    }
    out[0] *= scale[0]; out[1] *= scale[0]; out[2] *= scale[0];
    out[4] *= scale[1]; out[5] *= scale[1]; out[6] *= scale[1];
    out[8] *= scale[2]; out[9] *= scale[2]; out[10] *= scale[2];
    out[12] = pos[0]; out[13] = pos[1]; out[14] = pos[2];
    return out;
  }
  function project(vp, p, w, h) {
    const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12];
    const y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
    const z = vp[2] * p[0] + vp[6] * p[1] + vp[10] * p[2] + vp[14];
    const cw = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
    if (cw <= 0.05) return null;
    return { x: (x / cw * 0.5 + 0.5) * w, y: (1 - (y / cw * 0.5 + 0.5)) * h, depth: z / cw, w: cw };
  }

  // ---------- 程序化贴图 ----------
  function rngSeed(s) { let x = s >>> 0; return function () { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; }; }
  function makeCanvas(size) { const c = document.createElement('canvas'); c.width = c.height = size; return c; }
  function hexRgb(hex) {
    const n = parseInt(hex.replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function shade(rgb, k) {
    return 'rgb(' + Math.max(0, Math.min(255, rgb[0] * k | 0)) + ',' +
      Math.max(0, Math.min(255, rgb[1] * k | 0)) + ',' +
      Math.max(0, Math.min(255, rgb[2] * k | 0)) + ')';
  }
  function textureFor(kind, baseHex, seed) {
    const S = 256, c = makeCanvas(S), g = c.getContext('2d');
    const rgb = hexRgb(baseHex || '#808080');
    const rnd = rngSeed(seed || 7);
    g.fillStyle = shade(rgb, 1); g.fillRect(0, 0, S, S);
    if (kind === 'wood' || kind === 'desk' || kind === 'shelf' || kind === 'bed' || kind === 'chair' || kind === 'bench') {
      for (let i = 0; i < 8; i++) {
        const y = i * 32;
        g.fillStyle = shade(rgb, 0.86 + rnd() * 0.28);
        g.fillRect(0, y, S, 31);
        g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, y + 30, S, 2);
        for (let k = 0; k < 26; k++) {
          g.strokeStyle = 'rgba(0,0,0,' + (0.03 + rnd() * 0.06) + ')';
          g.lineWidth = 1; g.beginPath();
          const gy = y + 3 + rnd() * 25;
          g.moveTo(0, gy); g.bezierCurveTo(80, gy + (rnd() - 0.5) * 5, 170, gy + (rnd() - 0.5) * 5, S, gy);
          g.stroke();
        }
      }
    } else if (kind === 'floor') {
      for (let y = 0; y < S; y += 32) for (let x = 0; x < S; x += 32) {
        const off = ((y / 32) & 1) ? 16 : 0;
        g.fillStyle = shade(rgb, 0.82 + rnd() * 0.3);
        g.fillRect(x + off, y, 31, 31);
        g.strokeStyle = 'rgba(0,0,0,0.22)'; g.strokeRect(x + off + 0.5, y + 0.5, 30, 30);
      }
      for (let i = 0; i < 1800; i++) {
        g.fillStyle = 'rgba(255,255,255,' + (rnd() * 0.035) + ')';
        g.fillRect(rnd() * S, rnd() * S, 2, 2);
      }
    } else if (kind === 'wall') {
      for (let i = 0; i < 4200; i++) {
        const v = rnd() > 0.5 ? 255 : 0;
        g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (rnd() * 0.06) + ')';
        g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 3, 1 + rnd() * 3);
      }
      const gr = g.createLinearGradient(0, 0, 0, S);
      gr.addColorStop(0, 'rgba(0,0,0,0.16)'); gr.addColorStop(0.6, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.34)');
      g.fillStyle = gr; g.fillRect(0, 0, S, S);
      g.strokeStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.moveTo(0, 190); g.lineTo(S, 190); g.stroke();
    } else if (kind === 'window') {
      const gr = g.createLinearGradient(0, 0, 0, S);
      gr.addColorStop(0, '#0a1422'); gr.addColorStop(0.55, shade(rgb, 0.8)); gr.addColorStop(1, '#0b1119');
      g.fillStyle = gr; g.fillRect(0, 0, S, S);
      rnd();
      for (let i = 0; i < 48; i++) {
        const bx = rnd() * S, by = 90 + rnd() * 140, bw = 6 + rnd() * 18, bh = 12 + rnd() * 70;
        g.fillStyle = 'rgba(8,13,20,' + (0.45 + rnd() * 0.4) + ')';
        g.fillRect(bx, by, bw, bh);
        if (rnd() > 0.62) {
          g.fillStyle = 'rgba(245,196,120,' + (0.25 + rnd() * 0.55) + ')';
          g.fillRect(bx + 2, by + 3 + rnd() * (bh - 8), 2 + rnd() * 2, 2);
        }
      }
      g.strokeStyle = 'rgba(220,230,240,0.28)'; g.lineWidth = 3;
      g.strokeRect(2, 2, S - 4, S - 4);
      g.beginPath(); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.stroke();
    } else if (kind === 'metal') {
      for (let i = 0; i < S; i += 2) {
        g.fillStyle = 'rgba(255,255,255,' + (rnd() * 0.05) + ')'; g.fillRect(0, i, S, 1);
      }
      g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = 2; g.strokeRect(3, 3, S - 6, S - 6);
      for (let i = 0; i < 4; i++) {
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.beginPath(); g.arc(14 + (i % 2) * (S - 28), 14 + ((i >> 1)) * (S - 28), 3, 0, 6.3); g.fill();
      }
    } else if (kind === 'map') {
      g.fillStyle = '#cbb88f'; g.fillRect(0, 0, S, S);
      g.strokeStyle = 'rgba(60,48,34,0.5)'; g.lineWidth = 1;
      for (let i = 0; i < 16; i++) { g.beginPath(); g.moveTo(0, i * 16); g.lineTo(S, i * 16); g.stroke(); }
      g.strokeStyle = '#8f342c'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(30, 180); g.bezierCurveTo(90, 120, 150, 100, 230, 60); g.stroke();
      g.fillStyle = '#8f342c'; g.beginPath(); g.arc(30, 180, 4, 0, 6.3); g.arc(230, 60, 4, 0, 6.3); g.fill();
      g.fillStyle = '#4b3e2e'; g.font = 'bold 16px serif'; g.fillText('HKG', 18, 202); g.fillText('TPE', 204, 44);
    } else {
      for (let i = 0; i < 2200; i++) {
        g.fillStyle = 'rgba(0,0,0,' + (rnd() * 0.07) + ')';
        g.fillRect(rnd() * S, rnd() * S, 2, 2);
      }
    }
    return c;
  }

  // ---------- 2D 人物立绘（Limbus 风格：半身卡、硬边阴影、细线勾边） ----------
  function portraitCanvas(ch) {
    const W = 256, H = 512, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const coat = hexRgb(ch.coat), skin = hexRgb(ch.skin), hair = hexRgb(ch.hair), accent = hexRgb(ch.accent);
    const rnd = rngSeed(ch.name.length * 977 + ch.role.length * 31);

    // 柔和背光轮廓
    const halo = g.createRadialGradient(W / 2, H * 0.38, 10, W / 2, H * 0.38, 150);
    halo.addColorStop(0, 'rgba(255,235,200,0.22)'); halo.addColorStop(1, 'rgba(255,235,200,0)');
    g.fillStyle = halo; g.fillRect(0, 0, W, H);

    g.lineJoin = 'round'; g.lineCap = 'round';
    const stroke = '#141418';

    // 大衣主体（梯形剪影）
    g.beginPath();
    g.moveTo(96, 214); g.lineTo(160, 214); g.lineTo(206, 286); g.lineTo(220, 500);
    g.lineTo(36, 500); g.lineTo(50, 286); g.closePath();
    g.fillStyle = shade(coat, 0.85); g.fill();
    g.strokeStyle = stroke; g.lineWidth = 4; g.stroke();

    // 高光面（左侧光）
    g.beginPath();
    g.moveTo(96, 214); g.lineTo(126, 214); g.lineTo(112, 326); g.lineTo(82, 500); g.lineTo(36, 500); g.lineTo(50, 286); g.closePath();
    g.fillStyle = shade(coat, 1.18); g.fill();
    // 暗面（右侧）
    g.beginPath();
    g.moveTo(162, 214); g.lineTo(206, 286); g.lineTo(220, 500); g.lineTo(166, 500); g.lineTo(158, 310); g.closePath();
    g.fillStyle = shade(coat, 0.62); g.fill();

    // 翻领与衬衫
    g.beginPath(); g.moveTo(108, 212); g.lineTo(128, 296); g.lineTo(148, 212); g.closePath();
    g.fillStyle = '#ddd8cc'; g.fill(); g.strokeStyle = stroke; g.lineWidth = 3; g.stroke();
    g.beginPath(); g.moveTo(108, 212); g.lineTo(128, 296); g.lineTo(88, 268); g.closePath();
    g.fillStyle = shade(coat, 1.32); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(148, 212); g.lineTo(128, 296); g.lineTo(168, 268); g.closePath();
    g.fillStyle = shade(coat, 0.95); g.fill(); g.stroke();
    // 领带 / 领饰
    g.beginPath(); g.moveTo(122, 232); g.lineTo(134, 232); g.lineTo(140, 318); g.lineTo(128, 340); g.lineTo(116, 318); g.closePath();
    g.fillStyle = shade(accent, 0.9); g.fill(); g.strokeStyle = stroke; g.lineWidth = 2.5; g.stroke();

    // 颈部
    g.fillStyle = shade(skin, 0.85);
    g.fillRect(114, 184, 28, 36);
    g.strokeStyle = stroke; g.lineWidth = 3; g.strokeRect(114, 184, 28, 36);

    // 头部
    g.beginPath();
    g.moveTo(98, 96); g.quadraticCurveTo(128, 74, 158, 96);
    g.lineTo(162, 156); g.quadraticCurveTo(158, 196, 128, 202);
    g.quadraticCurveTo(98, 196, 94, 156); g.closePath();
    g.fillStyle = shade(skin, 1); g.fill(); g.strokeStyle = stroke; g.lineWidth = 4; g.stroke();
    // 脸侧阴影
    g.beginPath(); g.moveTo(146, 92); g.quadraticCurveTo(162, 110, 162, 156);
    g.quadraticCurveTo(158, 196, 128, 202); g.lineTo(140, 186); g.quadraticCurveTo(152, 150, 146, 92); g.closePath();
    g.fillStyle = 'rgba(40,26,22,0.2)'; g.fill();

    // 头发
    g.beginPath();
    g.moveTo(90, 132); g.quadraticCurveTo(84, 70, 128, 62);
    g.quadraticCurveTo(176, 64, 166, 134);
    g.lineTo(156, 116); g.quadraticCurveTo(144, 98, 128, 106);
    g.quadraticCurveTo(108, 94, 98, 122); g.closePath();
    g.fillStyle = shade(hair, 1.05); g.fill(); g.strokeStyle = stroke; g.lineWidth = 4; g.stroke();
    // 发丝高光
    g.strokeStyle = 'rgba(255,245,225,0.18)'; g.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      g.beginPath(); g.moveTo(104 + i * 14, 78 + i * 3); g.quadraticCurveTo(112 + i * 14, 92, 108 + i * 16, 108); g.stroke();
    }

    // 五官（细线，冷静）
    g.strokeStyle = '#242023'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(104, 144); g.lineTo(120, 142); g.moveTo(136, 142); g.lineTo(152, 144); g.stroke();
    g.fillStyle = '#1d1b20';
    g.beginPath(); g.ellipse(112, 150, 3.2, 2.6, 0, 0, 6.3); g.fill();
    g.beginPath(); g.ellipse(144, 150, 3.2, 2.6, 0, 0, 6.3); g.fill();
    g.strokeStyle = 'rgba(60,40,38,0.7)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(128, 152); g.lineTo(125, 172); g.lineTo(131, 174); g.stroke();
    g.beginPath(); g.moveTo(118, 184); g.lineTo(138, 184); g.stroke();

    // 衣褶硬边线
    g.strokeStyle = 'rgba(12,12,16,0.45)'; g.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const bx = 64 + rnd() * 128;
      g.beginPath(); g.moveTo(bx, 300 + rnd() * 40); g.lineTo(bx + (rnd() - 0.5) * 40, 490); g.stroke();
    }
    // 口袋与纽扣
    g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 1.5;
    g.strokeRect(62, 360, 34, 10); g.strokeRect(160, 360, 34, 10);
    g.fillStyle = shade(accent, 1.1);
    for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(128, 322 + i * 42, 3, 0, 6.3); g.fill(); }

    // 底部渐隐，融进 3D 场景
    const fade = g.createLinearGradient(0, 420, 0, 512);
    fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,0.85)');
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = fade; g.fillRect(0, 420, W, 92);
    g.globalCompositeOperation = 'source-over';
    return c;
  }

  // ---------- 几何 ----------
  function boxMesh() {
    const p = [], n = [], t = [];
    const faces = [
      { no: [0, 0, 1], v: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
      { no: [0, 0, -1], v: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
      { no: [1, 0, 0], v: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
      { no: [-1, 0, 0], v: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
      { no: [0, 1, 0], v: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
      { no: [0, -1, 0], v: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] }
    ];
    const uv = [[0, 1], [1, 1], [1, 0], [0, 0]];
    faces.forEach(f => {
      [0, 1, 2, 0, 2, 3].forEach(idx => {
        p.push(f.v[idx][0], f.v[idx][1], f.v[idx][2]);
        n.push(f.no[0], f.no[1], f.no[2]);
        t.push(uv[idx][0], uv[idx][1]);
      });
    });
    return { pos: new Float32Array(p), norm: new Float32Array(n), uv: new Float32Array(t) };
  }
  function quadMesh() {
    return {
      pos: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]),
      norm: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
      uv: new Float32Array([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0])
    };
  }

  // ---------- 着色器 ----------
  const VS = `
    attribute vec3 aPos; attribute vec3 aNorm; attribute vec2 aUV;
    uniform mat4 uProj, uView, uModel;
    varying vec2 vUV; varying vec3 vN; varying vec3 vW;
    void main(){
      vec4 w = uModel * vec4(aPos,1.0);
      vW = w.xyz; vN = mat3(uModel) * aNorm; vUV = aUV;
      gl_Position = uProj * uView * w;
    }`;
  const FS = `
    precision mediump float;
    varying vec2 vUV; varying vec3 vN; varying vec3 vW;
    uniform sampler2D uTex;
    uniform vec3 uTint, uFog, uLightPos, uLightColor, uAmbient;
    uniform float uAlpha, uEmissive, uTexMix, uFogNear, uFogFar, uTime, uUnlit;
    void main(){
      vec4 tex = texture2D(uTex, vUV);
      vec3 col = mix(uTint, tex.rgb * uTint, uTexMix);
      float a = tex.a * uAlpha;
      if(a < 0.02) discard;
      if(uUnlit > 0.5){
        col = mix(col, uTint, 0.35);
      } else {
        vec3 N = normalize(vN);
        vec3 L = normalize(uLightPos - vW);
        float diff = max(dot(N,L),0.0);
        float d = length(uLightPos - vW);
        float att = 1.0 / (1.0 + 0.035*d + 0.018*d*d);
        vec3 lit = col * (uAmbient + uLightColor * diff * att * 2.2);
        lit += col * uEmissive;
        col = lit;
      }
      float dist = length(vW - uCamPos);
      float fog = smoothstep(uFogNear, uFogFar, dist);
      col = mix(col, uFog, fog * (1.0 - uUnlit*0.55));
      gl_FragColor = vec4(col, a);
    }`;
  // 补 uCamPos 声明
  const FRAG = FS.replace('uniform float uAlpha', 'uniform vec3 uCamPos;\nuniform float uAlpha');

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  function Renderer(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WEBGL_UNAVAILABLE');
    this.gl = gl; this.canvas = canvas;
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    this.prog = prog;
    this.A = {
      pos: gl.getAttribLocation(prog, 'aPos'),
      norm: gl.getAttribLocation(prog, 'aNorm'),
      uv: gl.getAttribLocation(prog, 'aUV')
    };
    this.U = {};
    ['uProj', 'uView', 'uModel', 'uTex', 'uTint', 'uFog', 'uLightPos', 'uLightColor', 'uAmbient',
      'uAlpha', 'uEmissive', 'uTexMix', 'uFogNear', 'uFogFar', 'uTime', 'uUnlit', 'uCamPos']
      .forEach(k => this.U[k] = gl.getUniformLocation(prog, k));

    this.buffers = {};
    [['box', boxMesh()], ['quad', quadMesh()]].forEach(([name, m]) => {
      const b = { pos: gl.createBuffer(), norm: gl.createBuffer(), uv: gl.createBuffer(), count: m.pos.length / 3 };
      gl.bindBuffer(gl.ARRAY_BUFFER, b.pos); gl.bufferData(gl.ARRAY_BUFFER, m.pos, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.norm); gl.bufferData(gl.ARRAY_BUFFER, m.norm, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.uv); gl.bufferData(gl.ARRAY_BUFFER, m.uv, gl.STATIC_DRAW);
      this.buffers[name] = b;
    });

    this.texCache = {};
    const wc = makeCanvas(2), wg = wc.getContext('2d');
    wg.fillStyle = '#ffffff'; wg.fillRect(0, 0, 2, 2);
    this.white = this.uploadCanvas(wc);
    this.proj = mat4(); this.view = mat4(); this.vp = mat4(); this.model = mat4();
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0.05, 0.07, 0.1, 1);
  }
  Renderer.prototype.uploadCanvas = function (c) {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  };
  Renderer.prototype.getTex = function (key, kind, hex, seed) {
    if (!this.texCache[key]) this.texCache[key] = this.uploadCanvas(textureFor(kind, hex, seed));
    return this.texCache[key];
  };
  Renderer.prototype.getPortrait = function (ch) {
    const key = 'P_' + ch.name;
    if (!this.texCache[key]) this.texCache[key] = this.uploadCanvas(portraitCanvas(ch));
    return this.texCache[key];
  };
  Renderer.prototype.draw = function (meshName, model, tex, opts) {
    const gl = this.gl, b = this.buffers[meshName], U = this.U, A = this.A;
    gl.bindBuffer(gl.ARRAY_BUFFER, b.pos); gl.enableVertexAttribArray(A.pos); gl.vertexAttribPointer(A.pos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.norm); gl.enableVertexAttribArray(A.norm); gl.vertexAttribPointer(A.norm, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.uv); gl.enableVertexAttribArray(A.uv); gl.vertexAttribPointer(A.uv, 2, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(U.uModel, false, model);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex || this.white);
    gl.uniform1i(U.uTex, 0);
    gl.uniform3fv(U.uTint, opts.tint || [1, 1, 1]);
    gl.uniform1f(U.uAlpha, opts.alpha === undefined ? 1 : opts.alpha);
    gl.uniform1f(U.uEmissive, opts.emissive || 0);
    gl.uniform1f(U.uTexMix, opts.texMix === undefined ? 1 : opts.texMix);
    gl.uniform1f(U.uUnlit, opts.unlit ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, b.count);
  };

  global.JM3D = {
    Renderer, mat4, identity, perspective, mul, lookAt, compose, project,
    hexRgb, textureFor, portraitCanvas
  };
})(window);
