import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  createCoverTexture,
  createPage01Texture,
  createPage02Texture,
  createPage03Texture,
  createPage04Texture,
  createPage05Texture,
  createPage06Texture,
  createPage07Texture,
  createPage08Texture,
  createPage09Texture,
  createPage10Texture,
  createPage11Texture,
  createPage12Texture,
} from "./bookTextures";

interface InteractiveBook3DProps {
  onStartClick?: () => void;
}

const TOTAL_SHEETS = 6;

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

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });

    // Supersample at 2x-3x so 3D book text renders razor-sharp HD even on 1x displays
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 2), 3);
    renderer.setPixelRatio(dpr);
    renderer.shadowMap.enabled = false;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;

    const canvas = renderer.domElement;
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    canvas.style.touchAction = "pan-y";
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);

    // Studio Lighting for 3D hardcover, spine, and ribbon
    const ambient = new THREE.AmbientLight(0xffffff, 1.35);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, 0.9);
    keyLight.position.set(2.5, 4.2, 5.5);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xe8f0e8, 0.45);
    fillLight.position.set(-4.0, -1.5, 3.5);
    scene.add(fillLight);

    // Root book group (centered dynamically when closed vs opened)
    const bookRoot = new THREE.Group();
    scene.add(bookRoot);

    const bookTilt = new THREE.Group();
    bookRoot.add(bookTilt);

    const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy(), 16);

    // Textures
    const coverTex = createCoverTexture(maxAniso, null);
    const p1Tex = createPage01Texture(maxAniso);
    const p2Tex = createPage02Texture(maxAniso);
    const p3Tex = createPage03Texture(maxAniso);
    const p4Tex = createPage04Texture(maxAniso);
    const p5Tex = createPage05Texture(maxAniso);
    const p6Tex = createPage06Texture(maxAniso);
    const p7Tex = createPage07Texture(maxAniso);
    const p8Tex = createPage08Texture(maxAniso);
    const p9Tex = createPage09Texture(maxAniso);
    const p10Tex = createPage10Texture(maxAniso);
    const p11Tex = createPage11Texture(maxAniso);
    const p12Tex = createPage12Texture(maxAniso);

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
    const backBoardGeom = new THREE.BoxGeometry(PAGE_W + 0.1, PAGE_H + 0.14, 0.055);
    backBoardGeom.translate((PAGE_W + 0.1) / 2 - 0.02, 0, -0.075);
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

    // Cream Paper Edge Block safely behind basePage (front face at z = -0.010)
    const paperBlockGeom = new THREE.BoxGeometry(PAGE_W - 0.02, PAGE_H - 0.02, 0.075);
    paperBlockGeom.translate((PAGE_W - 0.02) / 2, 0, -0.048);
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

    // Base Right Page (Page 12 - 0.018 units in front of paperBlock -> zero z-fighting!)
    const basePageGeom = new THREE.PlaneGeometry(PAGE_W, PAGE_H);
    basePageGeom.translate(PAGE_W / 2, 0, 0.008);
    const basePageMat = new THREE.MeshBasicMaterial({
      map: p12Tex,
      toneMapped: false,
    });
    const basePage = new THREE.Mesh(basePageGeom, basePageMat);
    bookTilt.add(basePage);

    // Helper to build a double-sided curved sheet with 1:1 HD contrast
    const coverFrontMat = new THREE.MeshBasicMaterial({
      map: coverTex,
      toneMapped: false,
    });

    interface SheetRig {
      group: THREE.Group;
      frontGeom: THREE.PlaneGeometry;
      backGeom: THREE.PlaneGeometry;
      frontBase: Float32Array;
      backBase: Float32Array;
      currentAngle: number;
      angularVel: number;
    }

    const createSheet = (
      frontMat: THREE.Material,
      backTex: THREE.Texture,
      zRest: number,
      withFrontBoard = false
    ): SheetRig => {
      const group = new THREE.Group();
      group.position.z = zRest;

      if (withFrontBoard) {
        // Hardcover board strictly separated from Cover (+0.016) and Page 01 (-0.064) -> zero z-fighting!
        const frontBoardGeom = new THREE.BoxGeometry(PAGE_W + 0.1, PAGE_H + 0.14, 0.032);
        frontBoardGeom.translate((PAGE_W + 0.1) / 2 - 0.02, 0, -0.032);
        const frontBoard = new THREE.Mesh(frontBoardGeom, leatherMat);
        group.add(frontBoard);
      }

      const frontGeom = buildSheetGeometry();
      if (withFrontBoard) {
        frontGeom.translate(0, 0, 0.016);
      }
      const frontBase = new Float32Array((frontGeom.attributes.position as THREE.BufferAttribute).array);
      const frontMesh = new THREE.Mesh(frontGeom, frontMat);
      group.add(frontMesh);

      const backGeom = buildSheetGeometry();
      backGeom.rotateY(Math.PI);
      // Place Page 01 at local z = -0.064 so when flipped (-PI), it sits safely IN FRONT of frontBoard!
      backGeom.translate(PAGE_W, 0, withFrontBoard ? -0.064 : -0.004);
      const backBase = new Float32Array((backGeom.attributes.position as THREE.BufferAttribute).array);

      const backMat = new THREE.MeshBasicMaterial({
        map: backTex,
        toneMapped: false,
      });
      const backMesh = new THREE.Mesh(backGeom, backMat);
      group.add(backMesh);

      bookTilt.add(group);
      return { group, frontGeom, backGeom, frontBase, backBase, currentAngle: 0, angularVel: 0 };
    };

    const pageMat = (tex: THREE.Texture) =>
      new THREE.MeshBasicMaterial({
        map: tex,
        toneMapped: false,
      });

    const sheet0 = createSheet(coverFrontMat, p1Tex, 0.150, true); // Hardcover + Page 01
    const sheet1 = createSheet(pageMat(p2Tex), p3Tex, 0.120); // Page 02 + Page 03
    const sheet2 = createSheet(pageMat(p4Tex), p5Tex, 0.098); // Page 04 + Page 05
    const sheet3 = createSheet(pageMat(p6Tex), p7Tex, 0.076); // Page 06 + Page 07
    const sheet4 = createSheet(pageMat(p8Tex), p9Tex, 0.054); // Page 08 + Page 09
    const sheet5 = createSheet(pageMat(p10Tex), p11Tex, 0.032); // Page 10 + Page 11

    const sheets = [sheet0, sheet1, sheet2, sheet3, sheet4, sheet5];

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
      const vFov = (camera.fov * Math.PI) / 180;
      const needH = 3.1; // Full book height + ribbon + shadow
      const needW = 4.65; // Full open book width + clean margin
      const zForH = (needH / 2) / Math.tan(vFov / 2);
      const zForW = (needW / 2) / (Math.tan(vFov / 2) * Math.max(aspect, 0.5));
      camera.position.set(0, 0.06, Math.max(zForH, zForW, 5.2));
      camera.lookAt(0, -0.06, 0);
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

    const onPointerUp = (e: PointerEvent) => {
      if (isDragging && dragDist < 8) {
        const rect = container.getBoundingClientRect();
        const clickedInside =
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom;
        if (clickedInside) {
          const isLeftSide = e.clientX < rect.left + rect.width / 2;
          setFlippedCount((prev) => {
            if (prev === 0) return 1;
            return isLeftSide ? Math.max(0, prev - 1) : prev < TOTAL_SHEETS ? prev + 1 : 0;
          });
        }
      }
      isDragging = false;
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    // Animation loop
    let rafId = 0;
    const timer = new THREE.Timer();
    timer.connect(document);

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      timer.update();
      const dt = Math.min(timer.getDelta(), 0.05);
      const t = timer.getElapsed();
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

      // Smooth critically-damped spring page-turn physics + exact non-intersecting depth ordering
      const stiffness = 34;
      const damping = 11.2;
      sheets.forEach((s, idx) => {
        const flipped = idx < targetCount;
        // Flat 0 when unflipped so right edges never tilt into basePage; -PI + 0.004*idx when flipped
        const targetAngle = flipped ? -Math.PI + 0.004 * idx : 0;
        const force = (targetAngle - s.currentAngle) * stiffness;
        s.angularVel = (s.angularVel + force * dt) * Math.max(0, 1 - damping * dt);
        s.currentAngle += s.angularVel * dt;
        s.group.rotation.y = s.currentAngle;

        const targetZ = flipped
          ? (idx === 0 ? 0.0 : 0.085 + (idx - 1) * 0.022)
          : (idx === 0 ? 0.150 : 0.120 - (idx - 1) * 0.022);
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
      timer.dispose();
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
      [coverTex, p1Tex, p2Tex, p3Tex, p4Tex, p5Tex, p6Tex, p7Tex, p8Tex, p9Tex, p10Tex, p11Tex, p12Tex, shadowTex].forEach((tx) => tx.dispose());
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
        className="w-full h-[315px] sm:h-[395px] lg:h-[435px] cursor-grab active:cursor-grabbing"
        aria-label="Buku 3D Interaktif SoalKu — klik untuk membalik halaman atau geser untuk memutar"
      />
    </div>
  );
};
