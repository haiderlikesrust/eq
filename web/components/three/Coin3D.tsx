"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * The 3D coin used on the home page and as the live preview on the launch page. Everything is generated in code
 * (geometry, textures, a studio environment for reflections), so it loads nothing from the network.
 */

const FACE_R = 1.4;
const BURN = "#ff7a3d";
const SHIELD = "#5eead4";

export type FaceSpec = { kind: "brand" } | { kind: "image"; src: string | null; symbol: string; hue: [number, number] };

function ringText(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, r: number, size: number, color: string) {
  ctx.save();
  ctx.font = `600 ${size}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const chars = text.split("");
  const step = (Math.PI * 2) / chars.length;
  chars.forEach((ch, i) => {
    const a = -Math.PI / 2 + i * step;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  });
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Base face (color map) and a glow layer (emissive map) for one side of the coin. */
function drawFace(spec: FaceSpec, img: HTMLImageElement | null): { map: THREE.CanvasTexture; glow: THREE.CanvasTexture } {
  const S = 1024;
  const c = S / 2;
  const base = document.createElement("canvas");
  base.width = base.height = S;
  const g = base.getContext("2d")!;
  const glowC = document.createElement("canvas");
  glowC.width = glowC.height = S;
  const e = glowC.getContext("2d")!;
  e.fillStyle = "#000";
  e.fillRect(0, 0, S, S);

  // metal face with fine engraved rings
  const rad = g.createRadialGradient(c * 0.8, c * 0.7, 40, c, c, c);
  rad.addColorStop(0, "#2a2a31");
  rad.addColorStop(0.7, "#141418");
  rad.addColorStop(1, "#0c0c0f");
  g.fillStyle = rad;
  g.fillRect(0, 0, S, S);
  g.strokeStyle = "rgba(255,255,255,0.035)";
  g.lineWidth = 2;
  for (let r = 40; r < c - 70; r += 14) {
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.strokeStyle = "rgba(255,255,255,0.12)";
  g.lineWidth = 3;
  g.beginPath();
  g.arc(c, c, c - 62, 0, Math.PI * 2);
  g.stroke();

  if (spec.kind === "brand") {
    ringText(g, "  BURN THE PROFIT  ·  REFUND THE LOSS  ·  EQUALIZE  ·", c, c, c - 32, 30, "rgba(255,255,255,0.34)");
    const w = S * 0.46;
    const h = S * 0.1;
    const x = c - w / 2;
    const bars: [number, string, string][] = [
      [c - h * 1.15, BURN, "#ffb08a"],
      [c + h * 0.15, "#b9f5ea", SHIELD],
    ];
    for (const [y, a, b] of bars) {
      for (const ctx of [g, e]) {
        const lin = ctx.createLinearGradient(x, 0, x + w, 0);
        lin.addColorStop(0, a);
        lin.addColorStop(1, b);
        ctx.fillStyle = lin;
        roundRect(ctx, x, y, w, h, h / 2);
        ctx.fill();
      }
    }
  } else {
    const r = c - 92;
    g.save();
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.clip();
    if (img) {
      const scale = Math.max((r * 2) / img.width, (r * 2) / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      g.drawImage(img, c - w / 2, c - h / 2, w, h);
    } else {
      const [h1, h2] = spec.hue;
      const grd = g.createRadialGradient(c * 0.75, c * 0.65, 20, c, c, r);
      grd.addColorStop(0, `hsl(${h1} 85% 62%)`);
      grd.addColorStop(0.7, `hsl(${h2} 70% 32%)`);
      grd.addColorStop(1, `hsl(${h2} 60% 14%)`);
      g.fillStyle = grd;
      g.fillRect(0, 0, S, S);
      g.fillStyle = "rgba(255,255,255,0.92)";
      g.font = `700 ${Math.round(S * 0.2)}px ui-sans-serif, system-ui, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(spec.symbol.slice(0, 4) || "?", c, c + 8);
    }
    // vignette so the art sits inside the rim
    const v = g.createRadialGradient(c, c, r * 0.6, c, c, r);
    v.addColorStop(0, "rgba(0,0,0,0)");
    v.addColorStop(1, "rgba(0,0,0,0.45)");
    g.fillStyle = v;
    g.fillRect(0, 0, S, S);
    g.restore();
    // the art itself glows slightly so it reads in the dark scene
    e.save();
    e.globalAlpha = 0.35;
    e.drawImage(base, 0, 0);
    e.restore();
    ringText(g, `  $${spec.symbol || "TICKER"}  ·  EQUALIZE  ·  $${spec.symbol || "TICKER"}  ·  3% → BURN + REFUND  ·`, c, c, c - 32, 28, "rgba(255,255,255,0.38)");
  }

  const map = new THREE.CanvasTexture(base);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const glow = new THREE.CanvasTexture(glowC);
  glow.colorSpace = THREE.SRGBColorSpace;
  return { map, glow };
}

function useFace(spec: FaceSpec) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const src = spec.kind === "image" ? spec.src : null;
  useEffect(() => {
    setImg(null);
    if (!src) return;
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => setImg(i);
    i.src = src;
  }, [src]);
  const key = spec.kind === "brand" ? "brand" : `${spec.src}|${spec.symbol}|${spec.hue.join(",")}|${!!img}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tex = useMemo(() => drawFace(spec, img), [key]);
  useEffect(
    () => () => {
      tex.map.dispose();
      tex.glow.dispose();
    },
    [tex],
  );
  return tex;
}

function CoinMesh({ front, back, spin = 0.45, pointer }: { front: FaceSpec; back: FaceSpec; spin?: number; pointer: RefObject<{ x: number; y: number; drag: number }> }) {
  const group = useRef<THREE.Group>(null);
  const f = useFace(front);
  const b = useFace(back);
  const rim = useMemo(() => {
    // profile of the rim: a raised, bevelled lip around recessed faces
    const p = [
      [FACE_R - 0.02, 0.085],
      [FACE_R + 0.03, 0.115],
      [1.5, 0.12],
      [1.56, 0.095],
      [1.58, 0.05],
      [1.58, -0.05],
      [1.56, -0.095],
      [1.5, -0.12],
      [FACE_R + 0.03, -0.115],
      [FACE_R - 0.02, -0.085],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const g = new THREE.LatheGeometry(p, 160);
    g.rotateX(Math.PI / 2);
    return g;
  }, []);
  const face = useMemo(() => new THREE.CircleGeometry(FACE_R, 160), []);

  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    const ptr = pointer.current;
    g.rotation.y += dt * spin + (ptr?.drag ?? 0);
    if (ptr) ptr.drag *= 0.9;
    const tx = (ptr?.y ?? 0) * 0.35;
    g.rotation.x += (tx - g.rotation.x) * 0.06;
    g.position.y = Math.sin(state.clock.elapsedTime * 0.9) * 0.06;
  });

  return (
    <group ref={group} rotation={[0.1, -0.5, 0]}>
      <mesh geometry={rim}>
        <meshStandardMaterial color="#8e8e98" metalness={1} roughness={0.26} />
      </mesh>
      <mesh geometry={face} position={[0, 0, 0.086]}>
        <meshStandardMaterial map={f.map} emissiveMap={f.glow} emissive="#ffffff" emissiveIntensity={1.15} metalness={0.55} roughness={0.38} />
      </mesh>
      <mesh geometry={face} position={[0, 0, -0.086]} rotation={[0, Math.PI, 0]}>
        <meshStandardMaterial map={b.map} emissiveMap={b.glow} emissive="#ffffff" emissiveIntensity={1.15} metalness={0.55} roughness={0.38} />
      </mesh>
    </group>
  );
}

function dotTexture() {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const g = cv.getContext("2d")!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.25, "rgba(255,255,255,0.6)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

/** Ember sparks rising off the coin: the Equalizer burning supply. */
function Sparks({ count = 140 }: { count?: number }) {
  const ref = useRef<THREE.Points>(null);
  const tex = useMemo(dotTexture, []);
  const { pos, col, life, vel } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const life = new Float32Array(count).map(() => Math.random());
    const vel = new Float32Array(count * 3);
    return { pos, col, life, vel };
  }, [count]);
  const ember = useMemo(() => new THREE.Color(BURN), []);
  const reset = (i: number) => {
    const a = Math.PI * (0.55 + Math.random() * 0.9);
    pos[i * 3] = Math.cos(a) * 1.5 + (Math.random() - 0.5) * 0.3;
    pos[i * 3 + 1] = Math.sin(a) * 1.2 - 0.4;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
    vel[i * 3] = (Math.random() - 0.5) * 0.12;
    vel[i * 3 + 1] = 0.35 + Math.random() * 0.55;
    vel[i * 3 + 2] = (Math.random() - 0.5) * 0.12;
    life[i] = 0;
  };
  useEffect(() => {
    for (let i = 0; i < count; i++) {
      reset(i);
      life[i] = Math.random();
      pos[i * 3 + 1] += life[i]! * 2;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);
  useFrame((_, dt) => {
    const d = Math.min(dt, 0.05);
    for (let i = 0; i < count; i++) {
      life[i]! += d * (0.35 + (i % 7) * 0.03);
      if (life[i]! >= 1) reset(i);
      pos[i * 3]! += vel[i * 3]! * d;
      pos[i * 3 + 1]! += vel[i * 3 + 1]! * d;
      pos[i * 3 + 2]! += vel[i * 3 + 2]! * d;
      const fade = Math.sin(Math.PI * life[i]!) * 0.9;
      col[i * 3] = ember.r * fade;
      col[i * 3 + 1] = ember.g * fade * (1 - life[i]! * 0.5);
      col[i * 3 + 2] = ember.b * fade * 0.6;
    }
    const geo = ref.current?.geometry;
    if (geo) {
      geo.attributes.position!.needsUpdate = true;
      geo.attributes.color!.needsUpdate = true;
    }
  });
  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[pos, 3]} />
        <bufferAttribute attach="attributes-color" args={[col, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.07} map={tex} vertexColors transparent depthWrite={false} blending={THREE.AdditiveBlending} sizeAttenuation />
    </points>
  );
}

/** An aqua ring of light orbiting the coin: the insurance pool around every trade. */
function ShieldRing({ count = 260 }: { count?: number }) {
  const ref = useRef<THREE.Points>(null);
  const tex = useMemo(dotTexture, []);
  const { pos, col, phase } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const r = 2.15 + (Math.random() - 0.5) * 0.14;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 0.06;
      pos[i * 3 + 2] = Math.sin(a) * r;
      phase[i] = Math.random() * Math.PI * 2;
    }
    return { pos, col, phase };
  }, [count]);
  const aqua = useMemo(() => new THREE.Color(SHIELD), []);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      const k = 0.25 + 0.75 * Math.max(0, Math.sin(t * 1.2 + phase[i]! + i * 0.05));
      col[i * 3] = aqua.r * k;
      col[i * 3 + 1] = aqua.g * k;
      col[i * 3 + 2] = aqua.b * k;
    }
    if (ref.current) {
      ref.current.rotation.y = t * 0.12;
      ref.current.geometry.attributes.color!.needsUpdate = true;
    }
  });
  return (
    <group rotation={[1.2, 0, 0.25]}>
      <points ref={ref}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[pos, 3]} />
          <bufferAttribute attach="attributes-color" args={[col, 3]} />
        </bufferGeometry>
        <pointsMaterial size={0.055} map={tex} vertexColors transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.15, 0.004, 8, 200]} />
        <meshBasicMaterial color={SHIELD} transparent opacity={0.25} />
      </mesh>
    </group>
  );
}

function Studio() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    return () => {
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return null;
}

/** Pauses rendering while the canvas is off screen. */
function useVisible(ref: RefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { rootMargin: "100px" });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return visible;
}

export function CoinScene({
  front = { kind: "brand" },
  back = { kind: "brand" },
  effects = true,
  spin = 0.45,
  className,
  cameraZ = 6.2,
}: {
  front?: FaceSpec;
  back?: FaceSpec;
  effects?: boolean;
  spin?: number;
  className?: string;
  cameraZ?: number;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0, drag: 0 });
  const dragging = useRef<number | null>(null);
  const visible = useVisible(wrap);

  return (
    <div
      ref={wrap}
      className={className}
      style={{ touchAction: "pan-y" }}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        pointer.current.x = ((e.clientX - r.left) / r.width) * 2 - 1;
        pointer.current.y = ((e.clientY - r.top) / r.height) * 2 - 1;
        if (dragging.current !== null) {
          pointer.current.drag = (e.clientX - dragging.current) * 0.004;
          dragging.current = e.clientX;
        }
      }}
      onPointerDown={(e) => (dragging.current = e.clientX)}
      onPointerUp={() => (dragging.current = null)}
      onPointerLeave={() => {
        dragging.current = null;
        pointer.current.x = pointer.current.y = 0;
      }}
    >
      <Canvas frameloop={visible ? "always" : "never"} dpr={[1, 1.75]} camera={{ position: [0, 0, cameraZ], fov: 35 }} gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}>
        <Studio />
        <ambientLight intensity={0.15} />
        <directionalLight position={[3, 4, 5]} intensity={1.1} />
        <pointLight position={[-3.2, -0.6, 2.2]} color={BURN} intensity={22} distance={12} />
        <pointLight position={[3.2, 0.9, 2.2]} color={SHIELD} intensity={18} distance={12} />
        <CoinMesh front={front} back={back} spin={spin} pointer={pointer} />
        {effects && (
          <>
            <Sparks />
            <ShieldRing />
          </>
        )}
      </Canvas>
    </div>
  );
}
