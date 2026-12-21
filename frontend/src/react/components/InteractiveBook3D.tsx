import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  createCoverTexture,
  createPage01Texture,
  createPage02Texture,
  createPage03Texture,
  createPage04Texture,
  createPage05Texture,
  createPage06Texture,
} from "./bookTextures";

interface InteractiveBook3DProps {
  onStartClick?: () => void;
}

const TOTAL_SHEETS = 3;
const SPREAD_LABELS = ["Sampul", "Hal 01–02", "Hal 03–04", "Hal 05–06"];

const PAGE_W = 1.95;
const PAGE_H = 2.6;
const SEG_X = 24;

function buildSheetGeometry(): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(PAGE_W, PAGE_H, SEG_X, 1);
  // Shift pivot to x = 0 (left spine edge)
  geom.translate(PAGE_W / 2, 0, 0);
  return geom;
}

function applyPageCurl(geom: THREE.PlaneGeometry, basePositions: Float32Array, angleRad: number) {
  const pos = geom.attributes.position as THREE.BufferAttribute;
  // Angle goes from 0 (right) to -PI (left). Curl peaks around -PI/2.
  const progress = Math.min(1, Math.max(0, -angleRad / Math.PI));
  const bendStrength = Math.sin(progress * Math.PI) * 0.24;

  for (let i = 0; i < pos.count; i++) {
    const bx = basePositions[i * 3];
    const by = basePositions[i * 3 + 1];
    const u = bx / PAGE_W; // 0 at spine, 1 at outer edge
    const zOffset = Math.sin(u * Math.PI) * bendStrength;
    pos.setXYZ(i, bx, by, zOffset);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
}

export const InteractiveBook3D: React.FC<InteractiveBook3DProps> = ({ onStartClick }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [flippedCount, setFlippedCount] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);

  const targetFlippedRef = useRef<number>(0);
  useEffect(() => {
    targetFlippedRef.current = flippedCount;
  }, [flippedCount]);

  // Auto-advance spreads gently when not hovered/dragged
  useEffect(() => {
    if (isPaused) return;
    const delay = flippedCount === 0 ? 1800 : 3200;
    const timer = setTimeout(() => {
      setFlippedCount((prev) => (prev >= TOTAL_SHEETS ? 0 : prev + 1));
    }, delay);
    return () => clearTimeout(timer);
  }, [flippedCount, isPaused]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    const canvas = renderer.domElement;
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    canvas.style.touchAction = "pan-y";
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);

    // Studio Lighting
    const ambient = new THREE.AmbientLight(0xfffaf0, 1.45);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfff8eb, 1.65);
    keyLight.position.set(2.5, 4.2, 5.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xd8ead6, 0.65);
    fillLight.position.set(-4.0, -1.5, 3.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xf6e2e9, 0.45);
    rimLight.position.set(0, 3.5, -3.5);
    scene.add(rimLight);

    // Root book group (centered dynamically when closed vs opened)
    const bookRoot = new THREE.Group();
    scene.add(bookRoot);

    const bookTilt = new THREE.Group();
    bookRoot.add(bookTilt);

    const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);

    // Textures
    const coverTex = createCoverTexture(maxAniso, null);
    const p1Tex = createPage01Texture(maxAniso);
    const p2Tex = createPage02Texture(maxAniso);
    const p3Tex = createPage03Texture(maxAniso);
    const p4Tex = createPage04Texture(maxAniso);
    const p5Tex = createPage05Texture(maxAniso);
    const p6Tex = createPage06Texture(maxAniso);

    // Load dragon logo onto Cover asynchronously and refresh coverTex
    const logoImg = new Image();
    logoImg.crossOrigin = "anonymous";
    logoImg.onload = () => {
      const updated = createCoverTexture(maxAniso, logoImg);
      coverFrontMat.map = updated;
      coverFrontMat.needsUpdate = true;
      coverTex.dispose();
    };
    logoImg.src = "/mascot/dragon-head-logo.png";

    // Hardcover Back Board + Spine + Paper Block
    const backBoardGeom = new THREE.BoxGeometry(PAGE_W + 0.08, PAGE_H + 0.12, 0.06);
    backBoardGeom.translate((PAGE_W + 0.08) / 2 - 0.02, 0, -0.085);
    const leatherMat = new THREE.MeshStandardMaterial({
      color: 0x243e29,
      roughness: 0.62,
      metalness: 0.05,
    });
    const backBoard = new THREE.Mesh(backBoardGeom, leatherMat);
    backBoard.receiveShadow = true;
    bookTilt.add(backBoard);

    // Rounded Spine Cylinder
    const spineGeom = new THREE.CylinderGeometry(0.085, 0.085, PAGE_H + 0.12, 20, 1, false, Math.PI / 2, Math.PI);
    const spineMat = new THREE.MeshStandardMaterial({
      color: 0x182b1c,
      roughness: 0.55,
      metalness: 0.08,
    });
    const spineMesh = new THREE.Mesh(spineGeom, spineMat);
    spineMesh.position.set(-0.02, 0, -0.02);
    bookTilt.add(spineMesh);

    // Cream Paper Edge Block under right pages
    const paperBlockGeom = new THREE.BoxGeometry(PAGE_W - 0.02, PAGE_H - 0.02, 0.08);
    paperBlockGeom.translate((PAGE_W - 0.02) / 2, 0, -0.035);
    const paperEdgeMat = new THREE.MeshStandardMaterial({
      color: 0xf4eee0,
      roughness: 0.85,
    });
    const paperBlock = new THREE.Mesh(paperBlockGeom, paperEdgeMat);
    bookTilt.add(paperBlock);

    // Bookmark Ribbon hanging out bottom
    const ribbonGeom = new THREE.BoxGeometry(0.11, 0.42, 0.012);
    const ribbonMat = new THREE.MeshStandardMaterial({ color: 0xe295ab, roughness: 0.5 });
    const ribbon = new THREE.Mesh(ribbonGeom, ribbonMat);
    ribbon.position.set(PAGE_W * 0.62, -PAGE_H / 2 - 0.14, -0.03);
    ribbon.rotation.z = 0.06;
    bookTilt.add(ribbon);

    // Base Right Page (Page 06 - visible when all 3 sheets flipped)
    const basePageGeom = new THREE.PlaneGeometry(PAGE_W, PAGE_H);
    basePageGeom.translate(PAGE_W / 2, 0, 0.008);
    const basePageMat = new THREE.MeshStandardMaterial({
      map: p6Tex,
      roughness: 0.72,
      metalness: 0.02,
    });
    const basePage = new THREE.Mesh(basePageGeom, basePageMat);
    basePage.receiveShadow = true;
    bookTilt.add(basePage);

    // Helper to build a double-sided curved sheet
    const coverFrontMat = new THREE.MeshStandardMaterial({
      map: coverTex,
      roughness: 0.52,
      metalness: 0.06,
    });

    interface SheetRig {
      group: THREE.Group;
      frontGeom: THREE.PlaneGeometry;
      backGeom: THREE.PlaneGeometry;
      frontBase: Float32Array;
      backBase: Float32Array;
      currentAngle: number;
    }

    const createSheet = (
      frontMat: THREE.Material,
      backTex: THREE.Texture,
      zRest: number
    ): SheetRig => {
      const group = new THREE.Group();
      group.position.z = zRest;

      const frontGeom = buildSheetGeometry();
      const frontBase = new Float32Array((frontGeom.attributes.position as THREE.BufferAttribute).array);
      const frontMesh = new THREE.Mesh(frontGeom, frontMat);
      frontMesh.castShadow = true;
      frontMesh.receiveShadow = true;
      group.add(frontMesh);

      const backGeom = buildSheetGeometry();
      // Rotate Y by PI so back face points toward -Z in local coords (and +Z when flipped -PI)
      backGeom.rotateY(Math.PI);
      // Shift back to x = 0..PAGE_W? After rotateY(PI), x is -PAGE_W..0, which aligns with left side when group rotates -PI!
      // Wait: when group rotates by -PI around Y, local +X becomes -X! So backGeom should stay at x = 0..+PAGE_W with BackSide or rotateY(PI) around center.
      // Let's keep backGeom at x = 0..PAGE_W and flip normals/UVs cleanly via side: THREE.BackSide? No, BackSide mirrors text!
      // Correct way: rotateY(Math.PI) around center x = PAGE_W / 2!
      backGeom.translate(PAGE_W, 0, -0.004);
      const backBase = new Float32Array((backGeom.attributes.position as THREE.BufferAttribute).array);

      const backMat = new THREE.MeshStandardMaterial({
        map: backTex,
        roughness: 0.72,
        metalness: 0.02,
      });
      const backMesh = new THREE.Mesh(backGeom, backMat);
      backMesh.castShadow = true;
      backMesh.receiveShadow = true;
      group.add(backMesh);

      bookTilt.add(group);
      return { group, frontGeom, backGeom, frontBase, backBase, currentAngle: 0 };
    };

    const sheet0 = createSheet(coverFrontMat, p1Tex, 0.048); // Hardcover + Page 01
    const sheet1 = createSheet(
      new THREE.MeshStandardMaterial({ map: p2Tex, roughness: 0.72, metalness: 0.02 }),
      p3Tex,
      0.032
    ); // Page 02 + Page 03
    const sheet2 = createSheet(
      new THREE.MeshStandardMaterial({ map: p4Tex, roughness: 0.72, metalness: 0.02 }),
      p5Tex,
      0.018
    ); // Page 04 + Page 05

    const sheets = [sheet0, sheet1, sheet2];

    // Soft Ground Shadow Disc
    const shadowCanvas = document.createElement("canvas");
    shadowCanvas.width = 256;
    shadowCanvas.height = 256;
    const sctx = shadowCanvas.getContext("2d")!;
    const sgrad = sctx.createRadialGradient(128, 128, 10, 128, 128, 124);
    sgrad.addColorStop(0, "rgba(24, 43, 28, 0.28)");
    sgrad.addColorStop(1, "rgba(24, 43, 28, 0)");
    sctx.fillStyle = sgrad;
    sctx.fillRect(0, 0, 256, 256);
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 1.4),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
    );
    shadowPlane.position.set(0, -PAGE_H / 2 - 0.36, -0.2);
    shadowPlane.rotation.x = -Math.PI / 2.4;
    scene.add(shadowPlane);

    // Resize handling (responsive camera distance for mobile & desktop)
    const updateSize = () => {
      const w = container.clientWidth || 320;
      const h = container.clientHeight || 300;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // Fit open book (width ~4.2 units) comfortably on both narrow mobile and wide desktop
      const aspect = w / h;
      camera.position.set(0, 0.15, aspect < 1.15 ? 7.3 : aspect < 1.45 ? 6.2 : 5.4);
      camera.lookAt(0, -0.05, 0);
      camera.updateProjectionMatrix();
    };

    const resizeObs = new ResizeObserver(updateSize);
    resizeObs.observe(container);
    updateSize();

    // Pointer drag-to-tilt + click-to-flip
    let isDragging = false;
    let dragDist = 0;
    let prevX = 0;
    let prevY = 0;
    let userTiltX = 0;
    let userTiltY = 0;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      dragDist = 0;
      prevX = e.clientX;
      prevY = e.clientY;
      setIsPaused(true);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) {
        // Subtle desktop hover parallax
        const rect = container.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
        userTiltY = nx * 0.14;
        userTiltX = ny * 0.08;
        return;
      }
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      dragDist += Math.hypot(dx, dy);
      prevX = e.clientX;
      prevY = e.clientY;
      userTiltY = Math.max(-0.55, Math.min(0.55, userTiltY + dx * 0.008));
      userTiltX = Math.max(-0.35, Math.min(0.35, userTiltX + dy * 0.006));
    };

    const onPointerUp = () => {
      if (isDragging && dragDist < 8) {
        setFlippedCount((prev) => (prev < TOTAL_SHEETS ? prev + 1 : 0));
      }
      isDragging = false;
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    // Animation loop
    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;
      const targetCount = targetFlippedRef.current;
      const isOpen = targetCount > 0;

      // Center book: shift spine to x = -PAGE_W/2 when closed, x = 0 when open
      const targetRootX = isOpen ? 0 : -PAGE_W / 2;
      bookRoot.position.x += (targetRootX - bookRoot.position.x) * Math.min(1, dt * 6);
      bookRoot.position.y = Math.sin(t * 1.4) * 0.04;

      // Smooth tilt
      const baseTiltX = isOpen ? 0.08 : 0.1;
      const baseTiltY = isOpen ? 0 : -0.18;
      if (!isDragging) {
        userTiltX *= 0.94;
        userTiltY *= 0.94;
      }
      bookTilt.rotation.x += (baseTiltX + userTiltX - bookTilt.rotation.x) * Math.min(1, dt * 7);
      bookTilt.rotation.y += (baseTiltY + userTiltY - bookTilt.rotation.y) * Math.min(1, dt * 7);

      // Animate sheets + vertex curl + depth ordering
      sheets.forEach((s, idx) => {
        const flipped = idx < targetCount;
        // Slight fan gap so flipped sheets don't z-fight
        const targetAngle = flipped ? -Math.PI + 0.025 * (TOTAL_SHEETS - idx) : -0.015 * idx;
        s.currentAngle += (targetAngle - s.currentAngle) * Math.min(1, dt * 6.5);
        s.group.rotation.y = s.currentAngle;

        // Z-rest adjusts smoothly when flipped so stacked left pages layer naturally
        const targetZ = flipped ? 0.018 + idx * 0.015 : 0.048 - idx * 0.015;
        s.group.position.z += (targetZ - s.group.position.z) * Math.min(1, dt * 8);

        applyPageCurl(s.frontGeom, s.frontBase, s.currentAngle);
        applyPageCurl(s.backGeom, s.backBase, s.currentAngle);
      });

      // Shadow scales with open state
      const targetShadowScale = isOpen ? 1.05 : 0.65;
      shadowPlane.scale.x += (targetShadowScale - shadowPlane.scale.x) * Math.min(1, dt * 6);

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
      [coverTex, p1Tex, p2Tex, p3Tex, p4Tex, p5Tex, p6Tex, shadowTex].forEach((tx) => tx.dispose());
      renderer.dispose();
      if (canvas.parentNode === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  return (
    <div
      className="flex flex-col items-center justify-center select-none w-full"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {/* Three.js WebGL Stage */}
      <div
        ref={containerRef}
        className="w-full h-[290px] sm:h-[360px] lg:h-[395px] cursor-grab active:cursor-grabbing"
        aria-label="Buku 3D Interaktif SoalKu — klik untuk membalik halaman atau geser untuk memutar"
      />

      {/* Compact Editorial Page Controls */}
      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
        <div className="inline-flex items-center gap-1 rounded-full bg-white/85 backdrop-blur-sm border border-[#B8CFB3] px-2 py-1 shadow-sm">
          <button
            type="button"
            onClick={() => {
              setIsPaused(true);
              setFlippedCount((prev) => (prev > 0 ? prev - 1 : TOTAL_SHEETS));
            }}
            className="w-7 h-7 rounded-full flex items-center justify-center text-[#243E29] hover:bg-[#E8F0E8] transition"
            aria-label="Halaman sebelumnya"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1 px-1">
            {SPREAD_LABELS.map((label, idx) => {
              const active = flippedCount === idx;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setIsPaused(true);
                    setFlippedCount(idx);
                  }}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold transition ${
                    active
                      ? "bg-[#243E29] text-[#FEFAF3]"
                      : "text-slate-600 hover:bg-[#E8F0E8]/70"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setIsPaused(true);
              setFlippedCount((prev) => (prev < TOTAL_SHEETS ? prev + 1 : 0));
            }}
            className="w-7 h-7 rounded-full flex items-center justify-center text-[#243E29] hover:bg-[#E8F0E8] transition"
            aria-label="Halaman berikutnya"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {onStartClick && flippedCount === TOTAL_SHEETS && (
          <button
            type="button"
            onClick={onStartClick}
            className="px-3.5 py-1.5 rounded-full bg-[#84A282] hover:bg-[#739071] text-white text-xs font-bold shadow-sm transition"
          >
            Mulai Belajar →
          </button>
        )}
      </div>
    </div>
  );
};
