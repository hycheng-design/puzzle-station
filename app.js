const PICTURES = [
  { id: "jesus", src: "images/1.jpg", name: "耶穌", en: "Jesus", w: 677, h: 1076 },
  { id: "mary", src: "images/2.jpg", name: "聖母瑪利亞", en: "Mary", w: 779, h: 1080 },
  { id: "bible", src: "images/3.jpg", name: "聖經", en: "Bible", w: 1100, h: 1021 },
  { id: "eucharist", src: "images/4.jpg", name: "聖體聖事", en: "Eucharist", w: 813, h: 1077 },
  { id: "computer", src: "images/5.jpg", name: "電腦", en: "Computer", w: 581, h: 1073 },
  { id: "spirit", src: "images/6.jpg", name: "聖神燭光", en: "Holy Spirit", w: 933, h: 1045 },
];

const BEST_KEY = "puzzle-station-best";
const MUTE_KEY = "puzzle-station-muted";
const app = document.querySelector("#app");
const voice = new Audio("audio/bravo.mp3");
const claps = new Audio("audio/applause.wav");
voice.preload = "auto";
claps.preload = "auto";

let screen = "gallery";
let picture = null;
let size = 3;
let pieces = [];
let pos = null;
let parent = [];
let moves = 0;
let startedAt = 0;
let elapsed = 0;
let dragging = null;
let hint = null;
let won = false;
let peek = false;
let leave = null;
let muted = localStorage.getItem(MUTE_KEY) === "1";
let z = [];
let timer = 0;
let layout = null;
let drag = null;
let round = 0;

voice.addEventListener("ended", () => {
  if (!muted) {
    claps.currentTime = 0;
    claps.play().catch(() => {});
  }
});

function bests() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveBest() {
  const all = bests();
  const key = `${picture.id}-${size}`;
  const prev = all[key];
  const next = { moves, ms: elapsed };
  const better = !prev || next.moves < prev.moves || (next.moves === prev.moves && next.ms < prev.ms);
  if (better) {
    all[key] = next;
    localStorage.setItem(BEST_KEY, JSON.stringify(all));
  }
  return better;
}

function formatTime(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function compress(list) {
  const next = list.slice();
  const find = (id) => {
    let cur = id;
    while (next[cur] !== cur) cur = next[cur];
    let walk = id;
    while (next[walk] !== cur) {
      const follow = next[walk];
      next[walk] = cur;
      walk = follow;
    }
    return cur;
  };
  for (let i = 0; i < next.length; i++) find(i);
  return next;
}

function unite(list, a, b) {
  const next = compress(list);
  if (next[a] !== next[b]) next[next[b]] = next[a];
  return compress(next);
}

function clusterIds(list, id) {
  const flat = compress(list);
  const root = flat[id];
  const ids = [];
  for (let i = 0; i < flat.length; i++) if (flat[i] === root) ids.push(i);
  return ids;
}

function linkedCount(list) {
  const flat = compress(list);
  const sizes = new Map();
  for (const root of flat) sizes.set(root, (sizes.get(root) || 0) + 1);
  let count = 0;
  for (const n of sizes.values()) if (n > 1) count += n;
  return count;
}

function isSolved(list) {
  const flat = compress(list);
  return flat.every((root) => root === flat[0]);
}

function fitInside(points, ids, cellW, cellH, tableW, tableH) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const id of ids) {
    minX = Math.min(minX, points[id].x);
    minY = Math.min(minY, points[id].y);
    maxX = Math.max(maxX, points[id].x + cellW);
    maxY = Math.max(maxY, points[id].y + cellH);
  }
  let dx = 0;
  let dy = 0;
  if (minX < 4) dx = 4 - minX;
  if (maxX + dx > tableW - 4) dx += tableW - 4 - (maxX + dx);
  if (minY < 4) dy = 4 - minY;
  if (maxY + dy > tableH - 4) dy += tableH - 4 - (maxY + dy);
  if (!dx && !dy) return points;
  const moving = new Set(ids);
  return points.map((point, index) => (moving.has(index) ? { x: point.x + dx, y: point.y + dy } : point));
}

function scatter(cellW, cellH, tableW, tableH) {
  const pad = 8;
  const maxX = Math.max(pad, tableW - cellW - pad);
  const maxY = Math.max(pad, tableH - cellH - pad);
  const cols = Math.max(1, Math.min(pieces.length, Math.floor((tableW - pad * 2) / Math.max(cellW, 1))));
  const rows = Math.max(1, Math.ceil(pieces.length / cols));
  const slots = [];
  for (let i = 0; i < pieces.length; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = cols === 1 ? pad : pad + (col / (cols - 1)) * (maxX - pad);
    const y = rows === 1 ? pad : pad + (row / (rows - 1)) * (maxY - pad);
    slots.push({
      x: Math.min(maxX, Math.max(pad, x + (Math.random() - 0.5) * 12)),
      y: Math.min(maxY, Math.max(pad, y + (Math.random() - 0.5) * 12)),
    });
  }
  const order = slots.map((_, index) => index);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return pieces.map((_, index) => slots[order[index]]);
}

function moveCluster(origin, id, dx, dy) {
  const ids = clusterIds(parent, id);
  const moving = new Set(ids);
  const moved = origin.map((point, index) => (moving.has(index) ? { x: point.x + dx, y: point.y + dy } : point));
  return fitInside(moved, ids, layout.cellW, layout.cellH, layout.w, layout.h);
}

function trySnap(points, id) {
  const flat = compress(parent);
  const root = flat[id];
  const movers = flat.map((item, index) => (item === root ? index : -1)).filter((index) => index >= 0);
  const limit = 0.46 * Math.min(layout.cellW, layout.cellH);
  let best = null;
  for (const a of movers) {
    for (let b = 0; b < pieces.length; b++) {
      if (flat[b] === root) continue;
      const dx = points[b].x + (pieces[a].col - pieces[b].col) * layout.cellW - points[a].x;
      const dy = points[b].y + (pieces[a].row - pieces[b].row) * layout.cellH - points[a].y;
      const dist = Math.hypot(dx, dy);
      if (dist <= limit && (!best || dist < best.dist)) best = { dx, dy, dist };
    }
  }
  if (!best) return { pos: points, parent: flat, snapped: false };
  const set = new Set(movers);
  let next = points.map((point, index) => (set.has(index) ? { x: point.x + best.dx, y: point.y + best.dy } : point));
  let groups = flat;
  for (const a of movers) {
    for (let b = 0; b < pieces.length; b++) {
      if (groups[a] === groups[b]) continue;
      const tx = next[b].x + (pieces[a].col - pieces[b].col) * layout.cellW;
      const ty = next[b].y + (pieces[a].row - pieces[b].row) * layout.cellH;
      if (Math.hypot(tx - next[a].x, ty - next[a].y) <= 2) groups = unite(groups, a, b);
    }
  }
  next = fitInside(next, clusterIds(groups, id), layout.cellW, layout.cellH, layout.w, layout.h);
  return { pos: next, parent: groups, snapped: true };
}

function center(points) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x + layout.cellW);
    maxY = Math.max(maxY, point.y + layout.cellH);
  }
  const dx = (layout.w - (maxX - minX)) / 2 - minX;
  const dy = (layout.h - (maxY - minY)) / 2 - minY;
  return points.map((point) => ({ x: point.x + dx, y: point.y + dy }));
}

function unlockAudio() {
  voice.load();
  claps.load();
}

function playWin() {
  if (muted) return;
  claps.pause();
  voice.currentTime = 0;
  voice.play().catch(() => {});
}

function startRound(nextSize) {
  size = nextSize;
  round += 1;
  pieces = [];
  let id = 0;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      pieces.push({ id: id++, row, col, rot: Math.round((Math.random() * 12 - 6) * 10) / 10 });
    }
  }
  parent = pieces.map((piece) => piece.id);
  z = pieces.map((piece) => piece.id + 1);
  pos = null;
  layout = null;
  moves = 0;
  startedAt = 0;
  elapsed = 0;
  dragging = null;
  hint = null;
  won = false;
  peek = false;
  leave = null;
  drag = null;
  screen = "play";
  render();
  requestAnimationFrame(measure);
}

function measure() {
  const table = document.querySelector(".table");
  if (!table || screen !== "play") return;
  const w = table.clientWidth;
  const h = table.clientHeight;
  if (w < 32 || h < 32) return;
  const aspect = picture.w / picture.h;
  const innerW = Math.max(40, w - 16);
  const innerH = Math.max(40, h - 16);
  let cellW = (innerW * 0.7) / size;
  let cellH = cellW / aspect;
  if (cellH * size > innerH * 0.7) {
    cellH = (innerH * 0.7) / size;
    cellW = cellH * aspect;
  }
  const minSide = Math.min(innerW, innerH) < 480 ? 48 : 64;
  if (Math.min(cellW, cellH) < minSide) {
    const scale = minSide / Math.min(cellW, cellH);
    if (cellW * scale * size <= innerW - 4 && cellH * scale * size <= innerH - 4) {
      cellW *= scale;
      cellH *= scale;
    }
  }
  if (!pos) pos = scatter(cellW, cellH, w, h);
  layout = { w, h, cellW, cellH };
  paintPieces();
}

function noteMove() {
  if (!startedAt) startedAt = performance.now();
  moves += 1;
  elapsed = performance.now() - startedAt;
}

function finishIfWon(nextPos, nextParent) {
  pos = nextPos;
  parent = nextParent;
  if (isSolved(parent)) {
    pos = center(pos);
    won = true;
    saveBest();
    playWin();
    window.setTimeout(() => render(), 500);
  }
  paintPieces();
  const stats = document.querySelector(".stats");
  const bar = document.querySelector(".track span");
  const linked = won ? size * size : linkedCount(parent);
  if (stats) stats.textContent = `${linked}/${size * size} · ${formatTime(elapsed)} · ${moves} 步`;
  if (bar) bar.style.width = `${(linked / (size * size)) * 100}%`;
}

function onDown(event, id) {
  if (event.button !== 0 || won || !pos || !layout) return;
  unlockAudio();
  const table = document.querySelector(".table").getBoundingClientRect();
  drag = {
    id,
    pointerId: event.pointerId,
    grabX: event.clientX - table.left - pos[id].x,
    grabY: event.clientY - table.top - pos[id].y,
    startX: event.clientX,
    startY: event.clientY,
    origin: pos.map((point) => ({ ...point })),
    moved: false,
  };
  event.currentTarget.setPointerCapture?.(event.pointerId);
}

function onMove(event) {
  if (!drag || event.pointerId !== drag.pointerId || !layout) return;
  if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 8) return;
  drag.moved = true;
  dragging = drag.id;
  const table = document.querySelector(".table").getBoundingClientRect();
  const x = event.clientX - table.left - drag.grabX;
  const y = event.clientY - table.top - drag.grabY;
  pos = moveCluster(drag.origin, drag.id, x - drag.origin[drag.id].x, y - drag.origin[drag.id].y);
  const top = Math.max(...z) + 1;
  clusterIds(parent, drag.id).forEach((pieceId, index) => {
    z[pieceId] = top + index;
  });
  paintPieces();
}

function onUp(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const current = drag;
  drag = null;
  dragging = null;
  if (!current.moved || !pos || !layout) {
    paintPieces();
    return;
  }
  noteMove();
  const snapped = trySnap(pos, current.id);
  finishIfWon(snapped.pos, snapped.parent);
}

function onHint() {
  if (won || !pos || !layout) return;
  unlockAudio();
  const flat = compress(parent);
  const sizes = new Map();
  for (const root of flat) sizes.set(root, (sizes.get(root) || 0) + 1);
  let bestRoot = 0;
  let bestSize = 0;
  for (const [root, count] of sizes) {
    if (count > bestSize) {
      bestSize = count;
      bestRoot = root;
    }
  }
  if (bestSize === pieces.length) return;
  const cluster = flat.map((root, index) => (root === bestRoot ? index : -1)).filter((index) => index >= 0);
  const set = new Set(cluster);
  let candidate = -1;
  let anchor = cluster[0];
  for (const id of cluster) {
    for (let other = 0; other < pieces.length; other++) {
      if (set.has(other)) continue;
      if (Math.abs(pieces[id].row - pieces[other].row) + Math.abs(pieces[id].col - pieces[other].col) !== 1) continue;
      candidate = other;
      anchor = id;
      break;
    }
    if (candidate >= 0) break;
  }
  if (candidate < 0) return;
  noteMove();
  const target = {
    x: pos[anchor].x + (pieces[candidate].col - pieces[anchor].col) * layout.cellW,
    y: pos[anchor].y + (pieces[candidate].row - pieces[anchor].row) * layout.cellH,
  };
  let next = pos.map((point, index) => (index === candidate ? target : point));
  const groups = unite(parent, candidate, anchor);
  next = fitInside(next, clusterIds(groups, anchor), layout.cellW, layout.cellH, layout.w, layout.h);
  hint = candidate;
  finishIfWon(next, groups);
  window.setTimeout(() => {
    hint = null;
    paintPieces();
  }, 1200);
}

function paintPieces() {
  const table = document.querySelector(".table");
  if (!table || !layout || !pos) return;
  table.innerHTML = "";
  for (const piece of pieces) {
    const point = pos[piece.id];
    const button = document.createElement("button");
    const joined = clusterIds(parent, piece.id).length > 1;
    button.type = "button";
    button.className = `jig${joined || won ? " is-joined" : " is-loose"}${dragging != null && clusterIds(parent, dragging).includes(piece.id) ? " is-drag" : ""}${hint === piece.id ? " is-hint" : ""}`;
    button.style.left = `${point.x}px`;
    button.style.top = `${point.y}px`;
    button.style.width = `${Math.ceil(layout.cellW)}px`;
    button.style.height = `${Math.ceil(layout.cellH)}px`;
    button.style.zIndex = String(z[piece.id] || 1);
    button.style.setProperty("--rot", `${piece.rot}deg`);
    button.style.backgroundImage = `url("${picture.src}")`;
    button.style.backgroundSize = `${size * 100}% ${size * 100}%`;
    button.style.backgroundPosition = `${(piece.col / (size - 1)) * 100}% ${(piece.row / (size - 1)) * 100}%`;
    button.setAttribute("aria-label", `${picture.name}，第 ${piece.row + 1} 行第 ${piece.col + 1} 塊`);
    button.addEventListener("pointerdown", (event) => onDown(event, piece.id));
    button.addEventListener("pointermove", onMove);
    button.addEventListener("pointerup", onUp);
    button.addEventListener("pointercancel", () => {
      drag = null;
      dragging = null;
      paintPieces();
    });
    table.appendChild(button);
  }
}

function el(html) {
  app.innerHTML = html;
}

function render() {
  window.clearInterval(timer);
  if (screen === "gallery") {
    el(`<main class="shell">
      <p class="kicker">校園開放日</p>
      <h1>拼圖小站</h1>
      <p class="lead">先選一幅圖，再選難度。小塊會打散在桌上，互相拼起來。<small>掃碼即可玩，不用安裝。</small></p>
      <ol class="steps"><li><span>1</span>選圖</li><li><span>2</span>選難度</li><li><span>3</span>拼回去</li></ol>
      <div class="gallery">${PICTURES.map((item) => `<button class="pic-card" data-id="${item.id}"><img src="${item.src}" alt="" draggable="false"><strong>${item.name}</strong><em>${item.en}</em></button>`).join("")}</div>
      <p class="note">九塊適合幼稚園，十六塊適合小學生。拼完會用廣東話讚你，並有拍掌聲。</p>
    </main>`);
    app.querySelectorAll("[data-id]").forEach((button) => {
      button.addEventListener("click", () => {
        unlockAudio();
        picture = PICTURES.find((item) => item.id === button.dataset.id);
        screen = "level";
        render();
      });
    });
    return;
  }

  if (screen === "level") {
    const all = bests();
    const card = (n) => {
      const best = all[`${picture.id}-${n}`];
      return `<button class="level-card" data-size="${n}"><span class="mini" style="grid-template-columns:repeat(${n},1fr)">${"<i></i>".repeat(n * n)}</span><span><strong>${n === 3 ? "九塊 · 初級" : "十六塊 · 挑戰"}</strong><em>${n === 3 ? "分成 9 塊，適合幼稚園" : "分成 16 塊，適合小學生"}</em><small>${best ? `最佳 ${best.moves} 步 · ${formatTime(best.ms)}` : "還沒有紀錄"}</small></span></button>`;
    };
    el(`<main class="shell">
      <button class="back" id="back">返回</button>
      <p class="kicker">${picture.en}</p>
      <h1>選難度</h1>
      <p class="lead">${picture.name}<small>選好之後，小塊會打散在桌上。</small></p>
      <div class="level-layout"><div class="level-art"><img src="${picture.src}" alt="${picture.name}"></div><div class="level-choices">${card(3)}${card(4)}</div></div>
    </main>`);
    app.querySelector("#back").addEventListener("click", () => {
      screen = "gallery";
      render();
    });
    app.querySelectorAll("[data-size]").forEach((button) => {
      button.addEventListener("click", () => startRound(Number(button.dataset.size)));
    });
    return;
  }

  const linked = won ? size * size : linkedCount(parent);
  const bits = Array.from({ length: 14 }, (_, i) => `<i style="--x:${8 + ((i * 41) % 84)}%;--delay:${(i % 7) * 40}ms;--c:${i % 2 ? "var(--ink)" : "var(--accent)"}"></i>`).join("");
  el(`<main class="play">
    <header>
      <div class="play-top">
        <button class="back" id="back">返回</button>
        <div><h1>${picture.name}</h1><p class="stats">${linked}/${size * size} · ${formatTime(elapsed)} · ${moves} 步</p></div>
      </div>
      <div class="track" aria-hidden="true"><span style="width:${(linked / (size * size)) * 100}%"></span></div>
      <div class="tools">
        <button class="tool" id="hint" ${won ? "disabled" : ""}>提示</button>
        <button class="tool" id="peek">看原圖</button>
        <button class="tool" id="replay">重拼</button>
        <button class="tool" id="mute" aria-pressed="${muted}">${muted ? "開聲音" : "關聲音"}</button>
      </div>
    </header>
    <div class="play-body"><div class="table" aria-label="拼圖桌"></div></div>
    <p class="sr" aria-live="polite">${won ? "你真係好叻呀！好似聖卡洛咁樣追隨主耶穌呀！" : ""}</p>
    ${peek ? `<div class="modal"><button class="backdrop" id="close-peek" aria-label="關閉"></button><div class="sheet"><h2>${picture.name}</h2><p>看一看，再回去拼。桌上沒有原圖。</p><img class="peek" src="${picture.src}" alt="${picture.name}"><div class="sheet-actions"><button class="btn btn-primary" id="close-peek-2">回去拼</button></div></div></div>` : ""}
    ${leave ? `<div class="modal"><button class="backdrop" id="stay"></button><div class="sheet"><h2>要離開這局嗎？</h2><p>現在離開，這局的進度不會保存。</p><div class="sheet-actions"><button class="btn btn-primary" id="stay-2">繼續拼</button><button class="btn" id="go">離開</button></div></div></div>` : ""}
    ${won ? `<div class="modal"><div class="confetti">${bits}</div><div class="backdrop"></div><div class="sheet"><h2>你真係好叻呀！</h2><p>好似聖卡洛咁樣追隨主耶穌呀！</p><dl class="score-row"><div><dt>步數</dt><dd>${moves}</dd></div><div><dt>時間</dt><dd>${formatTime(elapsed)}</dd></div></dl><div class="sheet-actions"><button class="btn btn-primary" id="again">再拼一次</button><button class="btn" id="levels">換難度</button><button class="btn" id="home">換一幅圖</button></div></div></div>` : ""}
  </main>`);

  const ask = (dest) => {
    if (moves > 0 && !won) {
      leave = dest;
      render();
      return;
    }
    if (dest === "level") {
      screen = "level";
      render();
    } else if (dest === "gallery") {
      screen = "gallery";
      render();
    } else startRound(size);
  };
  app.querySelector("#back").addEventListener("click", () => ask("level"));
  app.querySelector("#hint").addEventListener("click", onHint);
  app.querySelector("#peek").addEventListener("click", () => {
    peek = true;
    render();
  });
  app.querySelector("#replay").addEventListener("click", () => ask("replay"));
  app.querySelector("#mute").addEventListener("click", () => {
    muted = !muted;
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    if (muted) {
      voice.pause();
      claps.pause();
    }
    render();
  });
  app.querySelectorAll("#close-peek, #close-peek-2").forEach((button) => {
    button.addEventListener("click", () => {
      peek = false;
      render();
    });
  });
  app.querySelector("#stay")?.addEventListener("click", () => {
    leave = null;
    render();
  });
  app.querySelector("#stay-2")?.addEventListener("click", () => {
    leave = null;
    render();
  });
  app.querySelector("#go")?.addEventListener("click", () => {
    const dest = leave;
    leave = null;
    if (dest === "gallery") {
      screen = "gallery";
      render();
    } else if (dest === "replay") startRound(size);
    else {
      screen = "level";
      render();
    }
  });
  app.querySelector("#again")?.addEventListener("click", () => startRound(size));
  app.querySelector("#levels")?.addEventListener("click", () => {
    screen = "level";
    render();
  });
  app.querySelector("#home")?.addEventListener("click", () => {
    screen = "gallery";
    render();
  });
  if (!won) {
    timer = window.setInterval(() => {
      if (!startedAt || won) return;
      elapsed = performance.now() - startedAt;
      const stats = document.querySelector(".stats");
      if (stats) stats.textContent = `${linkedCount(parent)}/${size * size} · ${formatTime(elapsed)} · ${moves} 步`;
    }, 250);
  }
  requestAnimationFrame(measure);
}

render();
window.addEventListener("resize", () => {
  if (screen === "play") measure();
});
