/* 约翰·马杰斯：坠落的证词 —— 主逻辑 */
(function () {
  'use strict';
  const E = window.JM3D;

  // ---------- 运行时解码 ----------
  const KEY = [0x4d, 0x61, 0x67, 0x6e, 0x75, 0x73, 0x2d, 0x30, 0x31, 0x39, 0x34, 0x38, 0x43, 0x49, 0x36, 0x31];
  function decodeArchive(archive) {
    const bin = atob(archive.p);
    const out = new Uint8Array(bin.length);
    let s = 0x2b7e1516;
    for (let i = 0; i < bin.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      out[i] = bin.charCodeAt(i) ^ KEY[i & 15] ^ ((s >>> 16) & 0xff) ^ (i & 0x5a);
    }
    return JSON.parse(new TextDecoder('utf-8').decode(out));
  }
  let DATA;
  try { DATA = decodeArchive(window.__ARCHIVE__); }
  catch (err) { document.body.innerHTML = '<div style="padding:40px;color:#e5d7bd;font:16px sans-serif">archive decode failed</div>'; return; }

  // ---------- 状态 ----------
  const S = {
    scene: 0, clues: {}, solved: {}, dialog: null, panel: null,
    puzzle: null, yaw: 0, pitch: 0, x: 0, z: 0, key: {},
    dragging: false, mouseDownAt: 0, mouseMoved: 0,
    selectA: null, t: 0, danger: null, dangerTimer: 0,
    chapterShown: -1, started: false, failed: false, done: false
  };
  const $ = id => document.getElementById(id);
  const cv = $('gl'), R = new E.Renderer(cv);
  const scene = () => DATA.scenes[S.scene];
  const rgb = hex => { const a = E.hexRgb(hex); return [a[0] / 255, a[1] / 255, a[2] / 255]; };

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.floor(innerWidth * dpr); cv.height = Math.floor(innerHeight * dpr);
    R.gl.viewport(0, 0, cv.width, cv.height);
  }
  addEventListener('resize', resize); resize();

  // ---------- 场景切换 ----------
  function enterScene(idx) {
    S.scene = idx; const sc = scene();
    S.x = sc.spawn.x; S.z = sc.spawn.z; S.yaw = sc.spawn.yaw; S.pitch = 0;
    S.dialog = null; S.panel = null; S.puzzle = null; S.danger = null;
    $('chapter').textContent = sc.chapter;
    $('title').textContent = sc.title;
    $('subtitle').textContent = sc.subtitle;
    $('sceneIntro').textContent = sc.intro;
    $('sceneIntro').classList.add('show');
    clearTimeout(enterScene._timer);
    enterScene._timer = setTimeout(() => $('sceneIntro').classList.remove('show'), 5200);
    document.querySelectorAll('.chap').forEach((el, i) => el.classList.toggle('on', i === idx));
    if (sc.id === 'flight') startFlightSequence();
    updateHUD();
  }
  function startFlightSequence() {
    if (S.flightStarted) return;
    S.flightStarted = true;
    S.dangerQueue = DATA.assassination.map(a => Object.assign({ done: false }, a));
    S.danger = null; S.dangerTimer = 0;
  }

  // ---------- 场景几何生成 ----------
  function build(sc) {
    const p = sc.palette, sz = sc.size, w = sz.w, d = sz.d, h = sz.h;
    const P = E.mat4(), M = E.mat4();
    const setLight = () => {
      const gl = R.gl, U = R.U;
      gl.uniformMatrix4fv(U.uProj, false, R.proj);
      gl.uniformMatrix4fv(U.uView, false, R.view);
      gl.uniform3fv(U.uFog, rgb(p.fog));
      gl.uniform3fv(U.uLightPos, [0, h * 0.8, -d * 0.15]);
      gl.uniform3fv(U.uLightColor, rgb(p.light));
      gl.uniform3fv(U.uAmbient, [0.30, 0.32, 0.37]);
      gl.uniform1f(U.uFogNear, 4); gl.uniform1f(U.uFogFar, Math.max(w, d) * 1.6);
      gl.uniform3fv(U.uCamPos, [S.x, 1.62, S.z]);
      gl.uniform1f(U.uTime, S.t);
    };
    E.perspective(R.proj, 1.08, cv.width / cv.height, 0.08, 90);
    const cy = Math.cos(S.yaw), sy = Math.sin(S.yaw);
    const cx = S.x - Math.sin(S.yaw) * Math.sin(S.pitch) * 0.35;
    const cz = S.z - Math.cos(S.yaw) * Math.sin(S.pitch) * 0.35;
    const eye = [cx, 1.62 + Math.sin(S.pitch) * 0.35, cz];
    E.lookAt(R.view, eye, [cx - Math.sin(S.yaw) * 5, 1.62 + Math.sin(S.pitch) * 5, cz - Math.cos(S.yaw) * 5], [0, 1, 0]);
    E.mul(R.vp, R.proj, R.view);
    R.gl.clear(R.gl.COLOR_BUFFER_BIT | R.gl.DEPTH_BUFFER_BIT);
    setLight();

    const tex = (k, hex, seed) => R.getTex(sc.id + '_' + k, k, hex, seed);
    const drawBox = (x, y, z, sx, sy2, sz2, t, o) => {
      E.compose(M, [x, y, z], 0, [sx / 2, sy2 / 2, sz2 / 2]);
      R.draw('box', M, t, o || {});
    };

    // 地板 / 天花 / 四面墙
    drawBox(0, -0.06, 0, w, 0.12, d, tex('floor', p.floor, 11), {});
    drawBox(0, h + 0.06, 0, w, 0.12, d, tex('wall', p.wall, 23), { tint: [0.72, 0.72, 0.76] });
    drawBox(0, h / 2, -d / 2, w, h, 0.14, tex('wall', p.wall, 31), {});
    drawBox(0, h / 2, d / 2, w, h, 0.14, tex('wall', p.wall, 37), {});
    drawBox(-w / 2, h / 2, 0, 0.14, h, d, tex('wall', p.wall, 41), {});
    drawBox(w / 2, h / 2, 0, 0.14, h, d, tex('wall', p.wall, 43), {});
    // 踢脚线
    drawBox(0, 0.09, -d / 2 + 0.1, w, 0.18, 0.05, tex('metal', p.trim, 47), {});
    drawBox(-w / 2 + 0.1, 0.09, 0, 0.05, 0.18, d, tex('metal', p.trim, 53), {});

    // 道具
    (sc.props || []).forEach((pr, i) => {
      const c = pr.color || p.trim;
      const kind = pr.kind;
      const t = tex(kind, c, 100 + i * 17);
      const bw = pr.w || 0.7, bd = pr.d || 0.7, bh = pr.h || 0.9;
      const by = pr.y !== undefined ? pr.y : bh / 2;
      if (kind === 'window' || kind === 'map' || kind === 'sign') {
        E.compose(M, [pr.x, by, pr.z + 0.08], 0, [bw / 2, bh / 2, 1]);
        R.draw('quad', M, kind === 'window' ? tex('window', c, 200 + i * 13) : t,
          { unlit: kind === 'window', emissive: kind === 'window' ? 0.18 : 0.05 });
      } else if (kind === 'lamp') {
        drawBox(pr.x, by - bh / 2, pr.z, 0.06, bh, 0.06, tex('metal', '#6b6258', 9), {});
        drawBox(pr.x, by + bh / 2, pr.z, 0.42, 0.22, 0.42, R.white,
          { tint: rgb(p.lamp), texMix: 0, emissive: 0.95 });
      } else if (kind === 'rail') {
        drawBox(pr.x, bh, pr.z, bw, 0.07, 0.07, tex('metal', c, 71), {});
        for (let k = -2; k <= 2; k++) drawBox(pr.x + k * (bw / 5), bh / 2, pr.z, 0.05, bh, 0.05, tex('metal', c, 71), {});
      } else if (kind === 'seat') {
        drawBox(pr.x, 0.42, pr.z, 0.62, 0.12, 0.62, t, {});
        drawBox(pr.x, 0.92, pr.z - 0.28, 0.62, 0.96, 0.12, t, {});
        drawBox(pr.x, 0.22, pr.z, 0.08, 0.4, 0.08, tex('metal', '#5c6670', 19), {});
      } else if (kind === 'plant') {
        drawBox(pr.x, 0.22, pr.z, 0.42, 0.44, 0.42, tex('wall', '#6b4b35', 5), {});
        drawBox(pr.x, 0.86, pr.z, 0.55, 0.9, 0.55, t, { alpha: 0.92 });
      } else {
        drawBox(pr.x, by, pr.z, bw, bh, bd, t, {});
      }
    });

    // 2D 人物立绘公告板（始终面向相机）
    const right = [R.view[0], R.view[4], R.view[8]];
    const up = [R.view[1], R.view[5], R.view[9]];
    (sc.actors || []).forEach((a, i) => {
      const ch = DATA.chars[a.char]; if (!ch) return;
      const alpha = a.alpha === undefined ? 1 : a.alpha;
      if (alpha <= 0.01) return;
      const H = 1.95, W = H * 0.5;
      E.compose(M, [a.x, H / 2, a.z], 0, [W / 2, H / 2, 1], right, up);
      R.draw('quad', M, R.getPortrait(ch), { unlit: true, alpha: alpha, texMix: 1 });
    });

    // 高亮可交互点
    const hud = [];
    (sc.hotspots || []).forEach((hs, i) => {
      const pulse = 0.4 + 0.28 * Math.sin(S.t * 2.6 + i);
      const isDanger = hs.danger === (S.danger && S.danger.id);
      const col = rgb(isDanger ? '#ff6b5c' : hs.goto ? '#7ad8c0' : hs.submit ? '#f0cf7a' : '#e8b96a');
      E.compose(M, [hs.x, hs.y, hs.z], 0, [hs.r * 0.18, hs.r * 0.18, hs.r * 0.18]);
      R.draw('box', M, R.white, { tint: col, texMix: 0, emissive: 0.9, alpha: pulse, unlit: true });
      const pt = E.project(R.vp, [hs.x, hs.y, hs.z], innerWidth, innerHeight);
      const on = pt && pt.x > -30 && pt.x < innerWidth + 30 && pt.y > -30 && pt.y < innerHeight + 30;
      if (on) {
        hud.push({ hs, pt, edge: false });
      } else {
        hud.push({ hs, pt: edgePoint(hs), edge: true });
      }
    });
    renderMarkers(hud);
  }

  // 屏幕外热点钉在屏幕边缘，带方向
  function edgePoint(hs) {
    const cxp = S.x, czp = S.z;
    const fx = -Math.sin(S.yaw), fz = -Math.cos(S.yaw);
    const rx = Math.cos(S.yaw), rz = -Math.sin(S.yaw);
    const dx = hs.x - cxp, dz = hs.z - czp;
    let fwd = dx * fx + dz * fz;
    let rgt = dx * rx + dz * rz;
    const len = Math.hypot(fwd, rgt) || 1;
    fwd /= len; rgt /= len;
    if (fwd < 0) { rgt = rgt >= 0 ? 1 : -1; fwd = -0.35; }
    const w = innerWidth, h = innerHeight;
    let x = w / 2 + rgt * w * 0.42, y = h * 0.5 - fwd * h * 0.30;
    const mx = 76, my = 78;
    x = Math.max(mx, Math.min(w - mx, x));
    y = Math.max(my, Math.min(h - my - 70, y));
    return { x, y };
  }

  // ---------- 交互标记 ----------
  const markers = $('markers');
  function renderMarkers(list) {
    let html = '';
    list.forEach(({ hs, pt, edge }) => {
      const col = (hs.danger && S.danger && hs.danger === S.danger.id) ? '#ff8d80' : hs.goto ? '#8ee8d2' : hs.submit ? '#ffd98a' : '#f2c47c';
      html += '<div class="marker ' + (edge ? 'edge' : '') + '" data-hs="' + hs.id + '" style="left:' + pt.x.toFixed(1) + 'px;top:' + pt.y.toFixed(1) +
        'px;--mc:' + col + '"><span class="dot"></span><span class="mt">' + (edge ? '↗ ' : '') + hs.label + '</span></div>';
    });
    markers.innerHTML = html;
  }
  markers.addEventListener('click', e => {
    const el = e.target.closest('.marker'); if (!el) return;
    e.stopPropagation(); trigger(el.dataset.hs);
  });

  // ---------- 移动与视角 ----------
  cv.addEventListener('mousedown', e => { S.dragging = true; S.mouseDownAt = performance.now(); S.mouseMoved = 0; });
  addEventListener('mouseup', e => {
    if (!S.dragging) return;
    S.dragging = false;
    if (S.mouseMoved < 6 && performance.now() - S.mouseDownAt < 400 && !S.panel && !S.dialog && !S.puzzle) pickCenter();
  });
  addEventListener('mousemove', e => {
    if (!S.dragging) return;
    S.mouseMoved += Math.abs(e.movementX) + Math.abs(e.movementY);
    S.yaw -= e.movementX * 0.0032;
    S.pitch = Math.max(-0.55, Math.min(0.55, S.pitch - e.movementY * 0.0028));
  });
  addEventListener('keydown', e => {
    const k = e.key.toLowerCase(); S.key[k] = true;
    if (k === 'tab') { e.preventDefault(); togglePanel('bag'); }
    if (k === 'q') { e.preventDefault(); togglePanel('board'); }
    if (k === 'e') pickCenter();
    if (k === 'escape') closeAll();
  });
  addEventListener('keyup', e => { S.key[e.key.toLowerCase()] = false; });

  function canMove() { return !S.panel && !S.dialog && !S.puzzle && !S.done && !S.failed; }

  function move(dt) {
    if (!canMove()) return;
    const sc = scene(), sp = 2.6 * dt;
    let f = 0, r = 0;
    if (S.key['w'] || S.key['arrowup']) f += 1;
    if (S.key['s'] || S.key['arrowdown']) f -= 1;
    if (S.key['a'] || S.key['arrowleft']) r -= 1;
    if (S.key['d'] || S.key['arrowright']) r += 1;
    if (!f && !r) return;
    const nx = S.x + (-Math.sin(S.yaw) * f + Math.cos(S.yaw) * r) * sp;
    const nz = S.z + (-Math.cos(S.yaw) * f - Math.sin(S.yaw) * r) * sp;
    const m = 0.45, hw = sc.size.w / 2 - m, hd = sc.size.d / 2 - m;
    S.x = Math.max(-hw, Math.min(hw, nx));
    S.z = Math.max(-hd, Math.min(hd, nz));
  }
  function pickCenter() {
    if (!canMove()) return;
    let best = null, bd = 1e9;
    (scene().hotspots || []).forEach(hs => {
      const dist = Math.hypot(hs.x - S.x, hs.z - S.z);
      if (dist > 3.4) return;
      const ang = Math.atan2(hs.x - S.x, hs.z - S.z);
      let diff = ang - (S.yaw + Math.PI);
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) > 0.42) return;
      const score = dist + Math.abs(diff) * 2;
      if (score < bd) { bd = score; best = hs; }
    });
    if (best) trigger(best.id);
  }

  // ---------- 触发热点 ----------
  function trigger(id) {
    if (S.panel || S.dialog || S.puzzle || S.done || S.failed) return;
    const hs = (scene().hotspots || []).find(h => h.id === id);
    if (!hs) return;
    if (S.danger) {
      if (hs.danger === S.danger.id) {
        const d = S.danger;
        d.done = true;
        S.danger = null; S.dangerTimer = 0;
        $('danger').classList.remove('show');
        toast(d.success);
        updateHUD();
      } else {
        toast('现在没时间处理这里。先处置发红的异常点。');
      }
      return;
    }
    if (hs.clue) gainClue(hs.clue);
    if (hs.goto) {
      const idx = DATA.scenes.findIndex(s => s.id === hs.goto);
      if (idx >= 0) enterScene(idx);
      return;
    }
    if (hs.puzzle) { S.puzzle = DATA.puzzles[hs.puzzle]; renderPuzzle(); return; }
    if (hs.submit) { submitCheck(); return; }
    if (hs.dialog) showDialog(hs.dialog);
  }

  function gainClue(id) {
    if (S.clues[id]) return;
    const c = DATA.clues[id]; if (!c) return;
    S.clues[id] = true;
    toast('收进档案 · ' + c.title);
    updateHUD();
    if (scene().id === 'flight') triggerFlightThreat(id);
  }
  function toast(msg) {
    const el = $('toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  // ---------- 对话 ----------
  function showDialog(lines) {
    S.dialog = { lines: lines.slice(), i: 0 };
    renderDialog();
  }
  function renderDialog() {
    const box = $('dialog');
    if (!S.dialog) { box.classList.remove('show'); return; }
    const d = S.dialog, line = d.lines[d.i], ch = DATA.chars[line.char];
    box.classList.add('show');
    $('dName').textContent = ch ? ch.name : '约翰马杰斯';
    $('dRole').textContent = ch ? ch.role : '';
    $('dText').textContent = line.text;
    $('dNext').textContent = d.i < d.lines.length - 1 ? '继续 →' : '收起';
  }
  $('dNext').onclick = () => {
    if (!S.dialog) return;
    S.dialog.i++;
    if (S.dialog.i >= S.dialog.lines.length) S.dialog = null;
    renderDialog();
  };

  // ---------- 档案 / 推理板 ----------
  function togglePanel(kind) {
    if (S.done || S.failed) return;
    if (S.panel === kind) { S.panel = null; }
    else { S.panel = kind; S.dialog = null; S.puzzle = null; }
    renderPanel();
    renderDialog();
    renderPuzzle();
    updateHUD();
  }
  function closeAll() {
    S.panel = null; S.dialog = null; S.puzzle = null;
    renderPanel(); renderDialog(); renderPuzzle(); updateHUD();
  }
  function clueList() {
    return Object.keys(S.clues).filter(k => S.clues[k]).map(k => DATA.clues[k]);
  }
  function renderPanel() {
    const wrap = $('panel');
    if (!S.panel) { wrap.classList.remove('show'); return; }
    wrap.classList.add('show');
    $('tabBag').classList.toggle('on', S.panel === 'bag');
    $('tabBoard').classList.toggle('on', S.panel === 'board');
    if (S.panel === 'bag') {
      const items = clueList();
      $('panelBody').innerHTML = '<div class="bag">' + (items.length ? items.map(c =>
        '<div class="clue"><div class="ct">' + c.title + '<span>' + c.tag + '</span></div><p>' + c.body + '</p></div>'
      ).join('') : '<p class="muted">档案还是空的。点击场景里的光点开始调查。</p>') + '</div>';
    } else {
      const items = clueList();
      const ded = Object.keys(S.solved);
      let html = '<div class="board"><p class="bhint">' + DATA.ui.boardEmpty + '</p>';
      html += '<div class="brow"><span class="blabel">已确立推论</span><div class="chips">' +
        (ded.length ? ded.map(k => '<span class="chip ok">' + DATA.deductions[k] + '</span>').join('')
          : '<span class="muted">还没有闭合的推论</span>') + '</div></div>';
      html += '<div class="brow"><span class="blabel">选择线索 A</span><div class="chips">' +
        items.map(c => '<button class="chip ' + (S.selectA === c.title ? 'sel' : '') + '" data-sel="' + c.title + '">' + c.title + '</button>').join('') + '</div></div>';
      html += '<button class="btn" id="deduceBtn">比对选中线索</button>';
      html += '<div class="brow"><span class="blabel">线索对照表</span><div class="pairlist">' +
        DATA.links.map(l => {
          const a = DATA.clues[l.a], b = DATA.clues[l.b];
          const has = S.clues[l.a] && S.clues[l.b];
          return '<div class="pair ' + (has ? 'avail' : '') + '">' + (S.solved[l.out] ? '✓ ' : '· ') +
            a.title + ' ＋ ' + b.title + '</div>';
        }).join('') + '</div></div></div>';
      $('panelBody').innerHTML = html;
      $('panelBody').querySelectorAll('[data-sel]').forEach(btn => btn.onclick = () => {
        S.selectA = btn.dataset.sel; renderPanel();
      });
      $('deduceBtn').onclick = tryDeduce;
    }
  }
  function tryDeduce() {
    if (!S.selectA) { toast('先选一条线索'); return; }
    const found = DATA.links.find(l => {
      if (S.solved[l.out]) return false;
      const a = DATA.clues[l.a].title, b = DATA.clues[l.b].title;
      return (S.selectA === a && S.clues[l.b]) || (S.selectA === b && S.clues[l.a]);
    });
    if (!found) { toast(DATA.ui.wrong); return; }
    S.solved[found.out] = true;
    S.selectA = null;
    showDialog([{ char: 'maj', text: found.title + '。' + found.text }]);
    // 推论解锁场景内隐藏热点
    if (found.out === 'l_basket') gainClue('c_sensor');
    toast(DATA.ui.solved);
    updateHUD(); renderPanel();
  }
  $('tabBag').onclick = () => togglePanel('bag');
  $('tabBoard').onclick = () => togglePanel('board');
  $('openBag').onclick = () => togglePanel('bag');
  $('openBoard').onclick = () => togglePanel('board');
  $('panelClose').onclick = closeAll;

  // ---------- 密码锁 ----------
  function renderPuzzle() {
    const box = $('puzzle');
    if (!S.puzzle) { box.classList.remove('show'); return; }
    box.classList.add('show');
    const pz = S.puzzle;
    const known = pz.clues.every(k => S.clues[k]);
    $('pzTitle').textContent = pz.name;
    $('pzHint').textContent = known ? pz.hint : '线索不足。先找齐与这把锁相关的记录。';
    $('pzInput').value = '';
    $('pzMsg').textContent = '';
  }
  $('pzGo').onclick = () => {
    const v = $('pzInput').value.trim();
    if (v === S.puzzle.answer) {
      const unlocked = S.puzzle.unlock;
      S.puzzle = null; renderPuzzle();
      gainClue(unlocked);
      showDialog([{ char: 'maj', text: '锁开了。' + DATA.clues[unlocked].body }]);
    } else {
      $('pzMsg').textContent = DATA.ui.wrong;
    }
  };
  $('pzClose').onclick = () => { S.puzzle = null; renderPuzzle(); };

  // ---------- 暗杀预警：拿到对应线索即触发，限时在场景内处置 ----------
  const THREAT_SECONDS = 16;

  function pendingThreats() {
    return S.dangerQueue ? S.dangerQueue.filter(d => !d.done) : [];
  }
  function triggerFlightThreat(clueId) {
    if (scene().id !== 'flight' || S.failed || S.done || S.danger) return;
    const d = pendingThreats().find(t => t.need === clueId);
    if (!d) return;
    S.danger = d; S.dangerTimer = 0;
    const box = $('danger');
    box.classList.add('show');
    $('dTitle').textContent = d.title;
    $('dText').textContent = d.fail + ' 在 ' + THREAT_SECONDS + ' 秒内处理发红的异常点，按档案里的记录处置。';
    $('dAction').textContent = '查看档案';
    $('dAction').onclick = () => { $('danger').classList.remove('show'); togglePanel('bag'); };
  }
  function updateFlightDanger(dt) {
    if (scene().id !== 'flight' || S.done || S.failed) return;
    if (S.danger) {
      S.dangerTimer += dt;
      if (S.dangerTimer >= THREAT_SECONDS) failFlight(S.danger);
      return;
    }
    const next = pendingThreats().find(t => S.clues[t.need]);
    if (next) triggerFlightThreat(next.need);
  }
  function failFlight(d) {
    S.failed = true; S.danger = null;
    $('danger').classList.remove('show');
    $('failTitle').textContent = DATA.ui.dead;
    $('failBody').textContent = d.fail + ' ' + DATA.ui.deadSub;
    $('failScreen').classList.add('show');
  }

  // ---------- 提交 / 结局 ----------
  function submitCheck() {
    const missing = DATA.requiredEvidence.filter(k => !S.clues[k]);
    if (missing.length) {
      const names = missing.map(k => DATA.clues[k].title).join('、');
      showDialog([{ char: 'maj', text: DATA.ui.needMore + ' 还缺：' + names }]);
      return;
    }
    S.done = true;
    $('endTitle').textContent = DATA.ui.complete;
    $('endBody').textContent = DATA.ui.completeSub;
    $('ending').classList.add('show');
    renderDialog();
  }

  // ---------- HUD ----------
  function updateHUD() {
    const n = clueList().length, total = Object.keys(DATA.clues).length;
    $('clueCount').textContent = n + ' / ' + total;
    $('dedCount').textContent = Object.keys(S.solved).length + ' / ' + DATA.links.length;
    const req = DATA.requiredEvidence.filter(k => S.clues[k]).length;
    $('progress').textContent = req + ' / ' + DATA.requiredEvidence.length;
  }

  // ---------- 主循环 ----------
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    S.t += dt;
    if (S.started && !S.done && !S.failed) {
      move(dt);
      updateFlightDanger(dt);
      build(scene());
    } else {
      R.gl.clear(R.gl.COLOR_BUFFER_BIT | R.gl.DEPTH_BUFFER_BIT);
    }
    requestAnimationFrame(loop);
  }

  // ---------- 开始 ----------
  $('startBtn').onclick = () => {
    S.started = true;
    $('startScreen').classList.add('gone');
    $('hud').classList.add('show');
    enterScene(0);
  };
  $('helpBtn').onclick = () => $('help').classList.toggle('show');
  $('helpClose').onclick = () => $('help').classList.remove('show');
  $('endClose').onclick = () => { $('ending').classList.remove('show'); };
  $('retryBtn').onclick = () => {
    S.failed = false;
    $('failScreen').classList.remove('show');
    S.flightStarted = false;
    enterScene(DATA.scenes.findIndex(s => s.id === 'flight'));
  };

  $('controls').textContent = DATA.ui.controls;
  $('startTitle').textContent = DATA.meta.title;
  $('startSub').textContent = DATA.meta.subtitle;
  $('startTag').textContent = DATA.meta.tagline;
  DATA.meta.chapters.forEach((c, i) => {
    const el = document.createElement('span');
    el.className = 'chap'; el.textContent = c;
    $('chapters').appendChild(el);
  });
  requestAnimationFrame(loop);
})();
