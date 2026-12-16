const root = document.documentElement;
root.classList.add("js");

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

const vertexShader = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aHome;
layout(location = 1) in vec2 aSea;
layout(location = 2) in vec4 aSeed;
uniform vec2 uView;
uniform float uDpr;
uniform float uTime;
uniform vec3 uMouse;
uniform vec3 uShip;
uniform float uForm;
uniform vec3 uSail;
uniform vec3 uHull;
uniform vec3 uWake;
uniform vec3 uSea;
uniform float uSeaAlpha;
out vec3 vColor;
out float vAlpha;
out float vAngle;

const float TAU = 6.2831853;

vec2 current(vec2 home, vec4 s, float t) {
  float span = uView.x + 120.0;
  float speed = 5.0 + s.x * 16.0;
  float x = mod(home.x * span + t * speed, span) - 60.0;
  float y = home.y * (uView.y + 80.0) - 40.0;
  y += sin(x * 0.0055 + t * 0.35 + s.y * TAU) * (6.0 + 14.0 * s.z);
  y += sin(x * 0.0018 - t * 0.22 + home.y * 9.0) * 26.0;
  return vec2(x, y);
}

vec2 vessel(vec2 home, vec4 s, float t) {
  float roll = sin(t * 0.8) * 0.035;
  float cr = cos(roll);
  float sr = sin(roll);
  vec2 p = vec2(home.x * cr - home.y * sr, home.x * sr + home.y * cr);
  p.y += sin(t * 1.1) * 0.012;
  p += vec2(sin(t * 1.7 + s.z * TAU), cos(t * 1.3 + s.w * TAU)) * 0.0028;
  return uShip.xy + p * uShip.z;
}

vec2 place(float t, out float formed) {
  vec2 sea = current(aSea, aSeed, t);
  if (aHome.z > 2.5) {
    formed = 0.0;
    return sea;
  }
  float local = clamp((uForm - aSeed.x * 0.4) / 0.6, 0.0, 1.0);
  formed = local * local * (3.0 - 2.0 * local);
  vec2 ship = vessel(aHome.xy, aSeed, t);
  vec2 d = ship - sea;
  vec2 side = vec2(-d.y, d.x);
  return mix(sea, ship, formed) + side * sin(formed * 3.14159) * (aSeed.y - 0.5) * 0.35;
}

void main() {
  float formed;
  float later;
  vec2 p = place(uTime, formed);
  vec2 q = place(uTime + 0.06, later);
  vec2 flow = q - p;
  float angle = atan(flow.y, flow.x + 0.0001);
  float shipAngle = (aSeed.w - 0.5) * 0.5 + sin(uTime * 0.8) * 0.035;
  angle = mix(angle, shipAngle, formed);

  vec2 away = p - uMouse.xy;
  float dist = length(away);
  float push = (1.0 - smoothstep(0.0, 160.0, dist)) * uMouse.z;
  vec2 dir = dist > 0.001 ? away / dist : vec2(0.0, 1.0);
  p += dir * push * 56.0 + vec2(-dir.y, dir.x) * push * 24.0;
  angle = mix(angle, atan(dir.y, dir.x), push * 0.85);

  vec3 own = aHome.z < 0.5 ? uSail : (aHome.z < 1.5 ? uHull : (aHome.z < 2.5 ? uWake : uSea));
  vec3 drift = aSeed.z > 0.84 ? uSail : uSea;
  float driftAlpha = uSeaAlpha * (0.3 + 0.7 * aSeed.y);
  vColor = mix(drift, own, formed);
  vAlpha = mix(driftAlpha, 0.94, formed);
  vAlpha *= 0.8 + 0.2 * sin(uTime * 1.7 + aSeed.x * 40.0);
  vAlpha = min(1.0, vAlpha + push * 0.45);
  vAngle = angle;

  float size = mix(5.5 + 3.5 * aSeed.y, 4.2 + 1.8 * aSeed.z, formed);
  gl_PointSize = size * uDpr * (1.0 + push * 0.5);
  vec2 clip = p / uView * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const fragmentShader = `#version 300 es
precision mediump float;
in vec3 vColor;
in float vAlpha;
in float vAngle;
out vec4 outColor;

void main() {
  vec2 p = gl_PointCoord - 0.5;
  float c = cos(vAngle);
  float s = sin(vAngle);
  vec2 q = vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
  vec2 spine = vec2(clamp(q.x, -0.32, 0.32), 0.0);
  float d = length(q - spine) - 0.11;
  float edge = fwidth(d);
  float m = 1.0 - smoothstep(-edge, edge, d);
  if (m < 0.01) {
    discard;
  }
  float a = vAlpha * m;
  outColor = vec4(vColor * a, a);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || "the shader did not compile");
  }
  return shader;
}

function program(gl) {
  const made = gl.createProgram();
  gl.attachShader(made, compile(gl, gl.VERTEX_SHADER, vertexShader));
  gl.attachShader(made, compile(gl, gl.FRAGMENT_SHADER, fragmentShader));
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(made) || "the shaders did not link");
  }
  return made;
}

function token(name) {
  const value = getComputedStyle(root).getPropertyValue(name).trim();
  if (value.startsWith("#") && value.length === 7) {
    return [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16) / 255);
  }
  return Number.parseFloat(value);
}

async function shipPoints(count) {
  const picture = new Image();
  picture.src = "assets/ship.svg";
  await picture.decode();
  const size = 320;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(picture, 0, 0, size, size);
  const pixels = context.getImageData(0, 0, size, size).data;
  const inked = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const at = (y * size + x) * 4;
      if (pixels[at + 3] < 140) {
        continue;
      }
      const [r, g, b] = [pixels[at], pixels[at + 1], pixels[at + 2]];
      const part = g > r + 50 && g > 100 ? 0 : b > 170 && r > 120 ? 2 : 1;
      inked.push(x, y, part);
    }
  }
  const points = new Float32Array(count * 3);
  const found = inked.length / 3;
  for (let i = 0; i < count; i += 1) {
    const pick = Math.floor(Math.random() * found) * 3;
    points[i * 3] = (inked[pick] + Math.random()) / size - 0.5;
    points[i * 3 + 1] = (inked[pick + 1] + Math.random()) / size - 0.5;
    points[i * 3 + 2] = inked[pick + 2];
  }
  return points;
}

async function startCurrent() {
  const canvas = document.querySelector(".current");
  const stages = [...document.querySelectorAll("[data-stage]")];
  const gl = !reducedMotion.matches && canvas.getContext("webgl2", { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!gl) {
    root.classList.add("no-webgl");
    return;
  }

  let shaders;
  try {
    shaders = program(gl);
  } catch {
    root.classList.add("no-webgl");
    return;
  }

  const small = innerWidth < 700;
  const shipCount = small ? 2600 : 4400;
  const seaCount = Math.round(clamp((innerWidth * innerHeight) / 250, 1800, 7200));
  const ship = await shipPoints(shipCount);
  const total = shipCount + seaCount;
  const data = new Float32Array(total * 9);
  for (let i = 0; i < total; i += 1) {
    const at = i * 9;
    const onShip = i < shipCount;
    data[at] = onShip ? ship[i * 3] : 0;
    data[at + 1] = onShip ? ship[i * 3 + 1] : 0;
    data[at + 2] = onShip ? ship[i * 3 + 2] : 3;
    data[at + 3] = Math.random();
    data[at + 4] = Math.random();
    for (let k = 5; k < 9; k += 1) {
      data[at + k] = Math.random();
    }
  }

  const vertices = gl.createVertexArray();
  gl.bindVertexArray(vertices);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const stride = 9 * 4;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 20);

  gl.useProgram(shaders);
  const uniform = (name) => gl.getUniformLocation(shaders, name);
  const at = {
    view: uniform("uView"),
    dpr: uniform("uDpr"),
    time: uniform("uTime"),
    mouse: uniform("uMouse"),
    ship: uniform("uShip"),
    form: uniform("uForm"),
    sail: uniform("uSail"),
    hull: uniform("uHull"),
    wake: uniform("uWake"),
    sea: uniform("uSea"),
    seaAlpha: uniform("uSeaAlpha"),
  };

  const paint = () => {
    gl.uniform3fv(at.sail, token("--particle-sail"));
    gl.uniform3fv(at.hull, token("--particle-hull"));
    gl.uniform3fv(at.wake, token("--particle-wake"));
    gl.uniform3fv(at.sea, token("--particle-sea"));
    gl.uniform1f(at.seaAlpha, token("--particle-sea-alpha"));
  };
  paint();
  matchMedia("(prefers-color-scheme: light)").addEventListener("change", paint);

  let dpr = 1;
  const fit = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  fit();
  addEventListener("resize", fit);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  const pointer = { x: -9999, y: -9999, tx: -9999, ty: -9999, on: 0, target: 0 };
  addEventListener("pointermove", (event) => {
    pointer.tx = event.clientX;
    pointer.ty = event.clientY;
    if (pointer.x < -9000) {
      pointer.x = pointer.tx;
      pointer.y = pointer.ty;
    }
    pointer.target = 1;
  }, { passive: true });
  const leave = () => {
    pointer.target = 0;
  };
  document.addEventListener("pointerleave", leave);
  addEventListener("pointerup", (event) => {
    if (event.pointerType !== "mouse") {
      leave();
    }
  });
  addEventListener("blur", leave);

  const vessel = { x: innerWidth * 0.7, y: innerHeight * 0.5, size: 400, form: 0 };
  const started = performance.now();

  const frame = (now) => {
    const seconds = (now - started) / 1000;
    const middle = innerHeight / 2;
    let best = null;
    let seen = 0;
    for (const stage of stages) {
      const box = stage.getBoundingClientRect();
      const offset = Math.abs(box.top + box.height / 2 - middle);
      const visible = clamp(1 - Math.max(0, offset - innerHeight * 0.22) / (innerHeight * 0.42), 0, 1);
      if (visible > seen || !best) {
        seen = visible;
        best = box;
      }
    }
    const intro = clamp((seconds - 0.35) / 2.6, 0, 1);
    const target = Math.pow(seen, 0.8) * intro;
    const size = Math.min(best.width, best.height);
    const follow = vessel.form < 0.05 ? 1 : 0.14;
    vessel.x += (best.left + best.width / 2 - vessel.x) * follow;
    vessel.y += (best.top + best.height / 2 - vessel.y) * follow;
    vessel.size += (size - vessel.size) * follow;
    vessel.form += (target - vessel.form) * 0.05;

    pointer.x += (pointer.tx - pointer.x) * 0.16;
    pointer.y += (pointer.ty - pointer.y) * 0.16;
    pointer.on += (pointer.target - pointer.on) * 0.06;

    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(at.view, innerWidth, innerHeight);
    gl.uniform1f(at.dpr, dpr);
    gl.uniform1f(at.time, seconds);
    gl.uniform3f(at.mouse, pointer.x, pointer.y, pointer.on);
    gl.uniform3f(at.ship, vessel.x, vessel.y, vessel.size);
    gl.uniform1f(at.form, vessel.form);
    gl.drawArrays(gl.POINTS, 0, total);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function type(terminal) {
  const lines = [...terminal.querySelectorAll(".t-line")];
  const showAll = () => {
    for (const line of lines) {
      if (line.dataset.out && !line.nextElementSibling?.classList.contains("t-out")) {
        const out = document.createElement("span");
        out.className = "t-out";
        out.textContent = line.dataset.out;
        line.after(out);
      }
    }
  };
  if (reducedMotion.matches) {
    showAll();
    return;
  }
  const jobs = lines.map((line) => {
    const command = line.querySelector(".t-cmd");
    const text = command.textContent;
    command.textContent = "";
    line.hidden = true;
    return { line, command, text };
  });
  const caret = document.createElement("span");
  caret.className = "caret";
  (async () => {
    await wait(500);
    for (const job of jobs) {
      job.line.hidden = false;
      job.line.append(caret);
      await wait(420);
      for (const letter of job.text) {
        job.command.textContent += letter;
        await wait(26 + Math.random() * 48);
      }
      await wait(280);
      caret.remove();
      if (job.line.dataset.out) {
        const out = document.createElement("span");
        out.className = "t-out";
        out.textContent = job.line.dataset.out;
        job.line.after(out);
      }
      await wait(650);
    }
    const last = document.createElement("span");
    last.className = "t-line";
    last.innerHTML = '<span class="t-prompt">PS&gt;</span> ';
    last.append(caret);
    terminal.querySelector("code").append(last);
  })();
}

function cycle(element) {
  const names = element.dataset.cycle.split("|");
  if (reducedMotion.matches || names.length < 2) {
    return;
  }
  let index = 0;
  let visible = false;
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  }).observe(element);
  (async () => {
    for (;;) {
      await wait(2600);
      if (!visible || document.hidden) {
        continue;
      }
      while (element.textContent.length > 0) {
        element.textContent = element.textContent.slice(0, -1);
        await wait(22);
      }
      index = (index + 1) % names.length;
      for (const letter of names[index]) {
        element.textContent += letter;
        await wait(40 + Math.random() * 40);
      }
    }
  })();
}

function reveal() {
  const watcher = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) {
        continue;
      }
      const element = entry.target;
      element.classList.add("is-in");
      watcher.unobserve(element);
      if (element.hasAttribute("data-typing")) {
        type(element);
      }
    }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
  for (const element of document.querySelectorAll("[data-reveal]")) {
    const siblings = [...element.parentElement.children].filter((child) => child.hasAttribute("data-reveal"));
    element.style.setProperty("--delay", `${Math.min(siblings.indexOf(element) * 0.08, 0.4)}s`);
    watcher.observe(element);
  }
}

function spotlight() {
  for (const card of document.querySelectorAll(".card")) {
    card.addEventListener("pointermove", (event) => {
      const box = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${event.clientX - box.left}px`);
      card.style.setProperty("--my", `${event.clientY - box.top}px`);
    });
  }
}

function headerOnScroll() {
  const bar = document.querySelector(".bar");
  let last = scrollY;
  addEventListener("scroll", () => {
    const now = scrollY;
    if (now > 160 && now > last + 6) {
      bar.classList.add("is-hidden");
    } else if (now < last - 6 || now < 160) {
      bar.classList.remove("is-hidden");
    }
    last = now;
  }, { passive: true });
  bar.addEventListener("focusin", () => bar.classList.remove("is-hidden"));
}

function parallax() {
  if (reducedMotion.matches) {
    return;
  }
  const pictures = [...document.querySelectorAll("[data-parallax]")];
  const move = () => {
    for (const picture of pictures) {
      const box = picture.closest("section").getBoundingClientRect();
      const progress = (box.top + box.height / 2 - innerHeight / 2) / innerHeight;
      picture.style.setProperty("--parallax", `${(progress * -70).toFixed(1)}px`);
    }
  };
  addEventListener("scroll", () => requestAnimationFrame(move), { passive: true });
  move();
}

function copyButtons() {
  for (const button of document.querySelectorAll("[data-copy]")) {
    button.addEventListener("click", async () => {
      const state = button.querySelector(".copy-state");
      try {
        await navigator.clipboard.writeText(button.dataset.copy);
        state.textContent = "copied";
      } catch {
        state.textContent = "select it";
      }
      button.classList.add("is-copied");
      await wait(1600);
      state.textContent = "copy";
      button.classList.remove("is-copied");
    });
  }
}

function video() {
  const art = document.querySelector(".art");
  const clip = art?.querySelector("video");
  if (!clip) {
    return;
  }
  if (reducedMotion.matches) {
    clip.remove();
    return;
  }
  clip.addEventListener("playing", () => clip.classList.add("is-playing"));
  new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) {
      clip.play().catch(() => clip.remove());
    } else {
      clip.pause();
    }
  }, { threshold: 0.15 }).observe(art);
}

function readout() {
  const panel = document.querySelector("[data-readout]");
  if (!panel || reducedMotion.matches) {
    return;
  }
  const state = panel.querySelector(".readout-state");
  const detail = panel.querySelector(".readout-detail");
  const meter = panel.querySelector(".readout-meter");
  const typed = panel.querySelector(".readout-typed");
  const steps = [
    { key: "running", state: "Running", detail: "3 containers", load: "78%", hold: 2600 },
    { key: "idle", state: "Idle", detail: "130 MB in VM", load: "24%", hold: 2200 },
    { key: "asleep", state: "Asleep", detail: "~18 MB host", load: "4%", hold: 3000 },
    { key: "asleep", state: "Asleep", detail: "~18 MB host", load: "4%", command: "docker ps", hold: 700 },
    { key: "waking", state: "Waking", detail: "", load: "40%", hold: 2400 },
    { key: "woke", state: "Running", detail: "woke in ~3 s", load: "78%", hold: 3200 },
  ];
  let visible = false;
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  }).observe(panel);
  (async () => {
    for (let index = 0; ; index = (index + 1) % steps.length) {
      while (!visible || document.hidden) {
        await wait(400);
      }
      const step = steps[index];
      if (index === 0) {
        typed.textContent = "";
      }
      if (step.command) {
        for (const letter of step.command) {
          typed.textContent += letter;
          await wait(70 + Math.random() * 50);
        }
      }
      panel.dataset.state = step.key;
      state.textContent = step.state;
      detail.textContent = step.detail;
      meter.style.setProperty("--load", step.load);
      await wait(step.hold);
    }
  })();
}

reveal();
spotlight();
headerOnScroll();
parallax();
copyButtons();
video();
readout();
document.querySelectorAll("[data-cycle]").forEach(cycle);
requestAnimationFrame(() => root.classList.add("is-ready"));
startCurrent().catch(() => root.classList.add("no-webgl"));
