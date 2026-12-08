import React, { useEffect, useRef } from "react";

interface TrajectoryParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  history: Array<{ x: number; y: number }>;
  radius: number;
  alpha: number;
  hue: "amber" | "cobalt" | "teal";
  speed: number;
  phase: number;
}

interface ClickPulse {
  x: number;
  y: number;
  born: number;
  hue: "amber" | "cobalt";
}

const VERTEX_SHADER = `
  attribute vec2 a_pos;
  void main() {
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

// Domain-warped Deep Ink silk & Honey-Amber / Cobalt / Teal liquid flow shader
const FRAGMENT_SHADER = `
  precision highp float;
  uniform float u_time;
  uniform vec2 u_resolution;
  uniform vec2 u_mouse;
  uniform vec2 u_click;
  uniform float u_pulse;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.02;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
    float aspect = u_resolution.x / max(u_resolution.y, 1.0);
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
    vec2 m = (u_mouse - 0.5) * vec2(aspect, 1.0);

    float t = u_time * 0.14;

    // Gentle cursor gravity & click shockwave distortion
    vec2 dm = p - m;
    float md = length(dm);
    p += dm * exp(-md * 2.4) * 0.12;

    vec2 dc = p - (u_click - 0.5) * vec2(aspect, 1.0);
    float cd = length(dc);
    float ring = sin(cd * 22.0 - (1.0 - u_pulse) * 14.0) * exp(-cd * 3.5) * u_pulse * 0.06;
    p += normalize(dc + vec2(0.0001)) * ring;

    vec2 q = vec2(
      fbm(p * 1.45 + vec2(t * 0.9, -t * 0.5)),
      fbm(p * 1.45 + vec2(-t * 0.6, t * 0.8) + 2.4)
    );
    vec2 r = vec2(
      fbm(p * 1.7 + 1.6 * q + vec2(1.7, 9.2) + t * 0.45),
      fbm(p * 1.7 + 1.6 * q + vec2(8.3, 2.8) - t * 0.38)
    );

    float f = fbm(p * 1.35 + 1.4 * r);

    vec3 inkBase = vec3(0.068, 0.084, 0.114);      // Deep Ink #11151D
    vec3 cobaltWave = vec3(0.114, 0.306, 0.847);   // Cobalt #1D4ED8
    vec3 tealGlow = vec3(0.059, 0.463, 0.431);     // Teal #0F766E
    vec3 amberSilk = vec3(0.953, 0.776, 0.467);    // Honey-Amber #F3C677

    // Keep upper center calm for typography; concentrate rich aurora currents lower & edges
    float edgeMask = smoothstep(0.05, 0.88, length(p * vec2(0.85, 1.15)));
    float ribbon = smoothstep(0.46, 0.82, f);
    float crest = smoothstep(0.68, 0.94, f + r.x * 0.25);

    vec3 col = inkBase;
    col = mix(col, cobaltWave * 0.42, clamp(q.x * 0.85 * (0.45 + 0.55 * edgeMask), 0.0, 1.0));
    col = mix(col, tealGlow * 0.36, clamp(ribbon * 0.65 * edgeMask, 0.0, 1.0));
    col += amberSilk * crest * 0.26 * (0.35 + 0.65 * edgeMask);
    col += amberSilk * exp(-md * 3.6) * 0.09;
    col += vec3(0.38, 0.65, 0.98) * max(ring * 4.5, 0.0);

    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * Dual-Layer Interactive Live Wallpaper (Zero External Assets):
 *   1. WebGL2/WebGL1 GLSL Domain-Warped Aurora & Silk Shader (Deep Ink, Cobalt,
 *      Teal & Honey-Amber currents reactive to cursor & clicks)
 *   2. 60fps Canvas 2D Clickstream Trajectory Constellation (flowing session paths,
 *      proximity links, mouse deflection & click impulse ripples)
 *   3. Calibrated radial Deep Ink scrim & subtle paper grain
 */
export const HeroBackdrop: React.FC = () => {
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trailCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    const trailCanvas = trailCanvasRef.current;
    if (!glCanvas || !trailCanvas) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let isVisible = true;

    let targetMouseX = 0.5;
    let targetMouseY = 0.5;
    let mouseX = 0.5;
    let mouseY = 0.5;
    let clickX = 0.5;
    let clickY = 0.5;
    let clickPulse = 0.0;

    // --- Layer 1: WebGL Shader Setup (WebGL2 preferred, WebGL1 fallback) ---
    const gl =
      (glCanvas.getContext("webgl2", { antialias: false, alpha: false }) as WebGLRenderingContext | null) ||
      (glCanvas.getContext("webgl", { antialias: false, alpha: false }) as WebGLRenderingContext | null);

    let program: WebGLProgram | null = null;
    let vs: WebGLShader | null = null;
    let fs: WebGLShader | null = null;
    let buf: WebGLBuffer | null = null;
    let uTime: WebGLUniformLocation | null = null;
    let uRes: WebGLUniformLocation | null = null;
    let uMouse: WebGLUniformLocation | null = null;
    let uClick: WebGLUniformLocation | null = null;
    let uPulse: WebGLUniformLocation | null = null;

    if (gl) {
      const compile = (type: number, src: string): WebGLShader | null => {
        const sh = gl.createShader(type);
        if (!sh) return null;
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
          gl.deleteShader(sh);
          return null;
        }
        return sh;
      };

      vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
      fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
      if (vs && fs) {
        program = gl.createProgram();
        if (program) {
          gl.attachShader(program, vs);
          gl.attachShader(program, fs);
          gl.linkProgram(program);
          if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
            gl.useProgram(program);
            buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(
              gl.ARRAY_BUFFER,
              new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
              gl.STATIC_DRAW
            );
            const loc = gl.getAttribLocation(program, "a_pos");
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

            uTime = gl.getUniformLocation(program, "u_time");
            uRes = gl.getUniformLocation(program, "u_resolution");
            uMouse = gl.getUniformLocation(program, "u_mouse");
            uClick = gl.getUniformLocation(program, "u_click");
            uPulse = gl.getUniformLocation(program, "u_pulse");
          } else {
            gl.deleteProgram(program);
            program = null;
          }
        }
      }
    }

    // --- Layer 2: Clickstream Trajectory Canvas Setup ---
    const ctx = trailCanvas.getContext("2d");
    const palette = {
      amber: "243, 198, 119",
      cobalt: "96, 165, 250",
      teal: "45, 212, 191",
    } as const;

    const particles: TrajectoryParticle[] = Array.from({ length: 64 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      vx: 0,
      vy: 0,
      history: [],
      radius: i % 4 === 0 ? 2.4 : 1.5 + Math.random() * 1.1,
      alpha: 0.42 + Math.random() * 0.48,
      hue: i % 5 === 0 ? "teal" : i % 3 === 0 ? "amber" : "cobalt",
      speed: 0.0008 + Math.random() * 0.001,
      phase: Math.random() * Math.PI * 2,
    }));

    const pulses: ClickPulse[] = [];

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;

      const glScale = Math.min(dpr, 1.5);
      glCanvas.width = Math.max(1, Math.floor(width * glScale));
      glCanvas.height = Math.max(1, Math.floor(height * glScale));
      if (gl) {
        gl.viewport(0, 0, glCanvas.width, glCanvas.height);
      }

      trailCanvas.width = Math.max(1, Math.floor(width * dpr));
      trailCanvas.height = Math.max(1, Math.floor(height * dpr));
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!width || !height) return;
      targetMouseX = e.clientX / width;
      targetMouseY = e.clientY / height;
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (!width || !height || reducedMotion) return;
      clickX = e.clientX / width;
      clickY = 1.0 - e.clientY / height;
      clickPulse = 1.0;
      pulses.push({
        x: e.clientX,
        y: e.clientY,
        born: performance.now(),
        hue: pulses.length % 2 === 0 ? "amber" : "cobalt",
      });
      if (pulses.length > 6) pulses.shift();

      for (const p of particles) {
        const px = p.x * width;
        const py = p.y * height;
        const dx = px - e.clientX;
        const dy = py - e.clientY;
        const dist = Math.hypot(dx, dy);
        if (dist > 1 && dist < 240) {
          const force = (1 - dist / 240) * 0.012;
          p.vx += (dx / dist) * force;
          p.vy += (dy / dist) * force;
        }
      }
    };

    const startTime = performance.now();

    const renderFrame = (now: number) => {
      const elapsedSec = reducedMotion ? 14.5 : (now - startTime) * 0.001 + 14.5;
      mouseX += (targetMouseX - mouseX) * 0.055;
      mouseY += (targetMouseY - mouseY) * 0.055;
      clickPulse = Math.max(0, clickPulse * 0.94);

      if (gl && program) {
        gl.uniform1f(uTime, elapsedSec);
        gl.uniform2f(uRes, glCanvas.width, glCanvas.height);
        gl.uniform2f(uMouse, mouseX, 1.0 - mouseY);
        gl.uniform2f(uClick, clickX, clickY);
        gl.uniform1f(uPulse, clickPulse);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      if (ctx) {
        ctx.clearRect(0, 0, width, height);
        const mxPx = mouseX * width;
        const myPx = mouseY * height;

        for (const p of particles) {
          if (!reducedMotion) {
            const angle =
              Math.sin(p.x * 4.5 + elapsedSec * 0.28 + p.phase) * 1.4 +
              Math.cos(p.y * 3.8 - elapsedSec * 0.22) * 1.1;

            p.vx = p.vx * 0.92 + Math.cos(angle) * p.speed * 0.08 + p.speed * 0.35;
            p.vy = p.vy * 0.92 + Math.sin(angle) * p.speed * 0.08;

            const px = p.x * width;
            const py = p.y * height;
            const dx = px - mxPx;
            const dy = py - myPx;
            const dist = Math.hypot(dx, dy);
            if (dist > 8 && dist < 170) {
              const push = (1 - dist / 170) * 0.0009;
              p.vx += (-dy / dist) * push * 0.7 + (dx / dist) * push * 0.35;
              p.vy += (dx / dist) * push * 0.7 + (dy / dist) * push * 0.35;
            }

            p.x += p.vx;
            p.y += p.vy;

            if (p.x > 1.03) {
              p.x = -0.03;
              p.history.length = 0;
            } else if (p.x < -0.03) {
              p.x = 1.03;
              p.history.length = 0;
            }
            if (p.y > 1.03) {
              p.y = -0.03;
              p.history.length = 0;
            } else if (p.y < -0.03) {
              p.y = 1.03;
              p.history.length = 0;
            }

            p.history.push({ x: p.x * width, y: p.y * height });
            if (p.history.length > 14) p.history.shift();
          } else if (p.history.length === 0) {
            p.history.push({ x: p.x * width, y: p.y * height });
          }
        }

        ctx.lineWidth = 0.85;
        for (let i = 0; i < particles.length; i++) {
          const a = particles[i];
          const ax = a.x * width;
          const ay = a.y * height;
          for (let j = i + 1; j < particles.length; j++) {
            const b = particles[j];
            const bx = b.x * width;
            const by = b.y * height;
            const d = Math.hypot(ax - bx, ay - by);
            if (d < 130) {
              const linkAlpha = (1 - d / 130) * 0.16;
              const rgb = a.hue === "amber" || b.hue === "amber" ? palette.amber : palette.cobalt;
              ctx.strokeStyle = `rgba(${rgb}, ${linkAlpha.toFixed(3)})`;
              ctx.beginPath();
              ctx.moveTo(ax, ay);
              ctx.lineTo(bx, by);
              ctx.stroke();
            }
          }
        }

        for (const p of particles) {
          const rgb = palette[p.hue];
          if (p.history.length > 1) {
            ctx.beginPath();
            ctx.moveTo(p.history[0].x, p.history[0].y);
            for (let k = 1; k < p.history.length; k++) {
              ctx.lineTo(p.history[k].x, p.history[k].y);
            }
            ctx.strokeStyle = `rgba(${rgb}, ${(p.alpha * 0.34).toFixed(3)})`;
            ctx.lineWidth = p.radius * 0.85;
            ctx.stroke();
          }

          const px = p.x * width;
          const py = p.y * height;
          const halo = ctx.createRadialGradient(px, py, 0, px, py, p.radius * 5.2);
          halo.addColorStop(0, `rgba(${rgb}, ${(p.alpha * 0.72).toFixed(3)})`);
          halo.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(px, py, p.radius * 5.2, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = `rgba(${rgb}, ${Math.min(1, p.alpha * 1.15).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, p.radius, 0, Math.PI * 2);
          ctx.fill();
        }

        for (let i = pulses.length - 1; i >= 0; i--) {
          const pulse = pulses[i];
          const age = (now - pulse.born) / 950;
          if (age >= 1) {
            pulses.splice(i, 1);
            continue;
          }
          const r = 12 + age * 165;
          const a = (1 - age) * 0.45;
          ctx.strokeStyle = `rgba(${palette[pulse.hue]}, ${a.toFixed(3)})`;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(pulse.x, pulse.y, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      if (!reducedMotion && isVisible && !document.hidden) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const observer =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            ([entry]) => {
              isVisible = entry ? entry.isIntersecting : true;
              if (isVisible && !reducedMotion && !document.hidden) {
                cancelAnimationFrame(rafId);
                rafId = requestAnimationFrame(renderFrame);
              } else {
                cancelAnimationFrame(rafId);
              }
            },
            { threshold: 0.05 }
          )
        : null;
    observer?.observe(glCanvas);

    const handleVisibility = () => {
      if (!document.hidden && isVisible && !reducedMotion) {
        cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(renderFrame);
      } else {
        cancelAnimationFrame(rafId);
      }
    };

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    document.addEventListener("visibilitychange", handleVisibility);
    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (gl) {
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        if (buf) gl.deleteBuffer(buf);
        if (program) gl.deleteProgram(program);
      }
    };
  }, []);

  return (
    <div className="hero-backdrop" aria-hidden="true">
      <canvas ref={glCanvasRef} className="hero-webgl" data-testid="hero-webgl-canvas" />
      <canvas ref={trailCanvasRef} className="hero-canvas" data-testid="hero-trail-canvas" />
      <div className="hero-scrim" />
      <div className="hero-grain" />
    </div>
  );
};
