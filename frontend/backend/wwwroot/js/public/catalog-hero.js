/* Campus Mate — Home page hero
   A tall, scroll-driven hero: as the visitor scrolls, the text chapters in
   the intro column cross-fade (as before) while, in sync, a 3D catalogue
   page physically turns and a generic home pops up. No real listing data
   here — that lives in the "Find a home" section below.
*/
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

(() => {
    const heroSection = document.querySelector('.catalog-hero');
    const stickyEl = document.getElementById('catalog-stage');
    const viewport = document.getElementById('catalog-viewport');
    const canvas = document.getElementById('catalog-canvas');
    if (!heroSection || !stickyEl || !viewport || !canvas) return;

    const loadingEl = document.getElementById('catalog-loading');
    const cueBtn = document.getElementById('catalog-cue');
    const chapters = [...document.querySelectorAll('.catalog-intro > [data-chapter]')];

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // =========================
    // STORY STAGES — just which generic house pops up per chapter (no
    // price/specs/listing data; the chapter text itself lives in the HTML).
    // =========================
    const STAGES = [{ house: 'loft' }, { house: 'studio' }, { house: 'family' }];
    const SEGMENTS = STAGES.length - 1;
    const INSERTION = 0.12;

    function clamp(number, min = 0, max = 1) {
        return Math.min(max, Math.max(min, number));
    }

    // =========================
    // RENDERER / SCENE / CAMERA
    // =========================
    const PAGE_W = 1;
    const PAGE_H = 1.3;
    const PAGE_Y = 0.004;
    const UNIT_X = PAGE_W * 0.5;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 20);
    const cameraTarget = new THREE.Vector3(0, 0.05, 0);
    const TUNE = { radius: 3.15, polar: 0.85, azimuth: -0.05 };

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.045).texture;
    pmrem.dispose();

    const sun = new THREE.DirectionalLight(0xffd9ad, 2.4);
    sun.position.set(-2.4, 3.2, 1.9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 8;
    sun.shadow.camera.left = -2;
    sun.shadow.camera.right = 2;
    sun.shadow.camera.top = 2;
    sun.shadow.camera.bottom = -2;
    sun.shadow.radius = 4;
    scene.add(sun);
    scene.add(new THREE.HemisphereLight(0xfff1d8, 0x1a2b22, 0.55));
    scene.add(new THREE.AmbientLight(0xffffff, 0.15));

    // =========================
    // PROCEDURAL TEXTURES
    // =========================
    function makePlasterNormal(size = 256) {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const ctx = c.getContext('2d');
        const img = ctx.createImageData(size, size);
        let height = new Float32Array(size * size);
        for (let i = 0; i < height.length; i++) height[i] = Math.random();
        const blur = (src) => {
            const out = new Float32Array(src.length);
            for (let y = 0; y < size; y++) {
                for (let x = 0; x < size; x++) {
                    let sum = 0;
                    for (let dy = -1; dy <= 1; dy++) {
                        for (let dx = -1; dx <= 1; dx++) {
                            const xx = (x + dx + size) % size;
                            const yy = (y + dy + size) % size;
                            sum += src[yy * size + xx];
                        }
                    }
                    out[y * size + x] = sum / 9;
                }
            }
            return out;
        };
        height = blur(blur(height));
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const x0 = height[y * size + ((x - 1 + size) % size)];
                const x1 = height[y * size + ((x + 1) % size)];
                const y0 = height[((y - 1 + size) % size) * size + x];
                const y1 = height[((y + 1) % size) * size + x];
                const dx = (x0 - x1) * 2.4;
                const dy = (y0 - y1) * 2.4;
                const len = Math.sqrt(dx * dx + dy * dy + 1);
                const idx = (y * size + x) * 4;
                img.data[idx] = (-dx / len) * 0.5 * 255 + 127;
                img.data[idx + 1] = (-dy / len) * 0.5 * 255 + 127;
                img.data[idx + 2] = (1 / len) * 0.5 * 255 + 127;
                img.data[idx + 3] = 255;
            }
        }
        ctx.putImageData(img, 0, 0);
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(2, 2);
        return tex;
    }

    function makeWoodTexture(size = 512, base = '#5a3a22', dark = '#2e1d10', light = '#8a5a34') {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const ctx = c.getContext('2d');
        ctx.fillStyle = base;
        ctx.fillRect(0, 0, size, size);
        const grad = ctx.createLinearGradient(0, 0, size, 0);
        grad.addColorStop(0, light);
        grad.addColorStop(0.5, base);
        grad.addColorStop(1, dark);
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = dark;
        for (let i = 0; i < 60; i++) {
            ctx.globalAlpha = 0.08 + Math.random() * 0.12;
            ctx.beginPath();
            let y = Math.random() * size;
            ctx.moveTo(0, y);
            for (let x = 0; x <= size; x += size / 8) {
                y += (Math.random() - 0.5) * 18;
                ctx.lineTo(x, y);
            }
            ctx.lineWidth = 0.6 + Math.random() * 1.4;
            ctx.stroke();
        }
        ctx.globalAlpha = 1;
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        return tex;
    }

    // Gilt page-edge: a warm gold-to-cream gradient with fine page-separation
    // lines, like the gilded edge of a premium hardbound catalogue.
    function makePageEdgeTexture() {
        const w = 64;
        const h = 256;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        const grad = ctx.createLinearGradient(0, 0, w, 0);
        grad.addColorStop(0, '#9a7633');
        grad.addColorStop(0.5, '#e8c479');
        grad.addColorStop(1, '#b8903f');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(90,64,20,0.4)';
        ctx.lineWidth = 1;
        for (let y = 2; y < h; y += 3) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
        }
        return new THREE.CanvasTexture(c);
    }

    // Leather cover: dark mottled base, a tooled gold border, a small
    // monogram, and a stitched seam down the spine (the fold line).
    function makeCoverTexture(w = 900, h = 596) {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#16251e';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 260; i++) {
            const x = Math.random() * w;
            const y = Math.random() * h;
            const r = 30 + Math.random() * 70;
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            const tone = Math.random() < 0.5 ? '10,18,14' : '35,48,38';
            g.addColorStop(0, `rgba(${tone},0.12)`);
            g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, w, h);
        }
        const gold = '#d8a95b';
        ctx.strokeStyle = gold;
        ctx.lineWidth = 3;
        ctx.strokeRect(14, 14, w - 28, h - 28);
        ctx.lineWidth = 1;
        ctx.strokeRect(22, 22, w - 44, h - 44);
        ctx.fillStyle = gold;
        ctx.font = 'italic 600 46px "Playfair Display", Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText('Campus Mate', w / 2, h / 2 + 16);
        ctx.textAlign = 'left';
        // spine seam (the fold between the two pages) with stitch ticks
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(w / 2, 0);
        ctx.lineTo(w / 2, h);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(216,169,91,0.5)';
        ctx.lineWidth = 1;
        for (let y = 10; y < h; y += 16) {
            ctx.beginPath();
            ctx.moveTo(w / 2 - 6, y);
            ctx.lineTo(w / 2 + 6, y);
            ctx.stroke();
        }
        return new THREE.CanvasTexture(c);
    }

    const plasterNormal = makePlasterNormal();
    const woodTexture = makeWoodTexture();
    const edgeTexture = makePageEdgeTexture();
    let coverTexture = makeCoverTexture();

    // =========================
    // BOOK COVER (no table surface — the book floats directly in the
    // section; only a soft contact shadow grounds it, via ShadowMaterial,
    // which stays invisible except where the book actually casts a shadow)
    // =========================
    const shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2), new THREE.ShadowMaterial({ opacity: 0.3 }));
    shadowCatcher.rotation.x = -Math.PI / 2;
    shadowCatcher.position.y = -0.03;
    shadowCatcher.receiveShadow = true;
    scene.add(shadowCatcher);

    const cover = new THREE.Mesh(
        new RoundedBoxGeometry(2 * PAGE_W + 0.26, 0.024, PAGE_H + 0.26, 3, 0.02),
        new THREE.MeshPhysicalMaterial({
            map: coverTexture,
            normalMap: plasterNormal,
            normalScale: new THREE.Vector2(0.35, 0.35),
            roughness: 0.55,
            clearcoat: 0.35,
            clearcoatRoughness: 0.25,
        }),
    );
    cover.position.y = -0.01;
    cover.receiveShadow = true;
    cover.castShadow = true;
    scene.add(cover);

    const edgeMat = new THREE.MeshStandardMaterial({ map: edgeTexture, roughness: 0.95 });
    const leftEdge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.016, PAGE_H * 0.94), edgeMat);
    leftEdge.position.set(-PAGE_W - 0.006, -0.004, 0);
    scene.add(leftEdge);
    const rightEdge = leftEdge.clone();
    rightEdge.position.x = PAGE_W + 0.006;
    scene.add(rightEdge);

    // =========================
    // PAGE GEOMETRY
    // =========================
    function makeStaticGeometry(sideSign) {
        const geo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, 1, 1);
        geo.rotateX(-Math.PI / 2);
        geo.translate((sideSign * PAGE_W) / 2, 0, 0);
        return geo;
    }

    const TURN_SEGMENTS = 28;
    function makeTurnGeometry() {
        const geo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, TURN_SEGMENTS, 1);
        geo.rotateX(-Math.PI / 2);
        geo.translate(PAGE_W / 2, 0, 0);
        geo.attributes.position.setUsage(THREE.DynamicDrawUsage);
        return geo;
    }

    const leftMesh = new THREE.Mesh(makeStaticGeometry(-1), new THREE.MeshStandardMaterial({ roughness: 0.92 }));
    const rightMesh = new THREE.Mesh(makeStaticGeometry(1), new THREE.MeshStandardMaterial({ roughness: 0.92 }));
    leftMesh.position.y = rightMesh.position.y = PAGE_Y;
    leftMesh.receiveShadow = rightMesh.receiveShadow = true;
    scene.add(leftMesh, rightMesh);
    const leftMat = leftMesh.material;
    const rightMat = rightMesh.material;

    const turnGeo = makeTurnGeometry();
    const turnBasePositions = turnGeo.attributes.position.array.slice();
    const turnFrontMat = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.FrontSide });
    const turnBackMat = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.BackSide });
    const turnFrontMesh = new THREE.Mesh(turnGeo, turnFrontMat);
    const turnBackMesh = new THREE.Mesh(turnGeo, turnBackMat);
    turnFrontMesh.castShadow = turnBackMesh.castShadow = true;
    scene.add(turnFrontMesh, turnBackMesh);

    function easeInOutCubic(t) {
        return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    }
    function easeOutBack(t) {
        const c1 = 1.7;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }

    function updateTurnGeometry(localT) {
        const arr = turnGeo.attributes.position.array;
        const theta0 = easeInOutCubic(localT) * Math.PI;
        const K = reducedMotion ? 0 : 1.15 * Math.sin(Math.PI * localT);
        for (let i = 0; i < arr.length; i += 3) {
            const s = turnBasePositions[i];
            const z = turnBasePositions[i + 2];
            let theta = theta0 - K * (s / PAGE_W);
            theta = Math.max(0, Math.min(Math.PI, theta));
            arr[i] = s * Math.cos(theta);
            arr[i + 1] = PAGE_Y + s * Math.sin(theta);
            arr[i + 2] = z;
        }
        turnGeo.attributes.position.needsUpdate = true;
        turnGeo.computeVertexNormals();
    }

    // =========================
    // PRINTED PAGE CANVASES (precomputed once per stage — cheap, only 3 of them)
    // =========================
    function paintPaper(ctx, w, h, spineSide) {
        ctx.fillStyle = '#f3ecd9';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 1800; i++) {
            const x = Math.random() * w;
            const y = Math.random() * h;
            const a = 0.015 + Math.random() * 0.03;
            ctx.fillStyle = Math.random() < 0.5 ? `rgba(90,70,40,${a})` : `rgba(255,255,255,${a})`;
            ctx.fillRect(x, y, 1, 1);
        }
        const spineX = spineSide === 'left' ? 0 : w;
        const fadeX = spineSide === 'left' ? w * 0.22 : w * 0.78;
        const grad = ctx.createLinearGradient(spineX, 0, fadeX, 0);
        grad.addColorStop(0, 'rgba(40,30,15,0.22)');
        grad.addColorStop(1, 'rgba(40,30,15,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        const vg = ctx.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, h * 0.78);
        vg.addColorStop(0, 'rgba(0,0,0,0)');
        vg.addColorStop(1, 'rgba(40,30,15,0.12)');
        ctx.fillStyle = vg;
        ctx.fillRect(0, 0, w, h);
    }

    const PAGE_PX_W = 760;
    const PAGE_PX_H = 1000;

    // The story text itself lives in the HTML chapters now, so both printed
    // pages are just a plain catalogue sheet — paper, a page number, a brand
    // footer — the kind of blank page a model would stand on.
    function renderPage(index, spineSide) {
        const w = PAGE_PX_W;
        const h = PAGE_PX_H;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        paintPaper(ctx, w, h, spineSide);
        const sg = ctx.createRadialGradient(w * 0.52, h * 0.6, 10, w * 0.52, h * 0.6, h * 0.36);
        sg.addColorStop(0, 'rgba(30,25,15,0.2)');
        sg.addColorStop(1, 'rgba(30,25,15,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#b7ac8d';
        ctx.font = '500 12px "DM Sans", Arial, sans-serif';
        ctx.fillText(`${String(index + 1).padStart(2, '0')} / ${String(STAGES.length).padStart(2, '0')}`, 56, h - 40);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#8a7a57';
        ctx.font = '600 13px "DM Sans", Arial, sans-serif';
        ctx.fillText('CAMPUS MATE · CATALOGUE 2026', w - 56, h - 40);
        ctx.textAlign = 'left';
        return c;
    }

    function makePageTexture(canvas) {
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        return tex;
    }

    // Built inside boot(), once the custom fonts have had a chance to load —
    // building them here at module-eval time would risk baking in fallback
    // system fonts if the Google Fonts @import hasn't resolved yet.
    let leftTextures = [];
    let rightTextures = [];

    // =========================
    // GENERIC HOUSES (built once; shown/hidden by scale, not rebuilt)
    // =========================
    function shade(hex, amt) {
        const c = new THREE.Color(hex);
        if (amt < 0) c.multiplyScalar(1 + amt);
        else c.lerp(new THREE.Color(0xffffff), amt);
        return c;
    }

    // Placeholder massings, standing in until real photo-derived 3D models
    // (generated externally) replace them.
    const HOUSE_KINDS = {
        loft: { massing: { width: 0.5, height: 0.3, depth: 0.3, windowCols: 2, balcony: false, ground: 'none' }, facadeColor: '#b98a5e' },
        studio: { massing: { width: 0.48, height: 0.36, depth: 0.32, windowCols: 1, balcony: true, ground: 'none' }, facadeColor: '#d9c19a' },
        family: { massing: { width: 0.62, height: 0.32, depth: 0.36, windowCols: 2, balcony: false, ground: 'garden' }, facadeColor: '#c9a876' },
    };

    function buildGenericHouse(kind) {
        const m = HOUSE_KINDS[kind].massing;
        const facadeColor = HOUSE_KINDS[kind].facadeColor;
        const trimColor = '#8a5a34';
        const glowColor = '#ffe3b0';

        const group = new THREE.Group();
        const facadeMat = new THREE.MeshPhysicalMaterial({
            color: facadeColor,
            roughness: 0.82,
            normalMap: plasterNormal,
            normalScale: new THREE.Vector2(0.5, 0.5),
            clearcoat: 0.05,
        });
        const roofMat = new THREE.MeshStandardMaterial({ color: shade(facadeColor, -0.32), roughness: 0.9 });
        const trimMat = new THREE.MeshPhysicalMaterial({ map: woodTexture, color: trimColor, roughness: 0.55 });
        const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x9fb8c9, roughness: 0.1, transmission: 0.7, thickness: 0.02, ior: 1.3 });
        const glowMat = new THREE.MeshBasicMaterial({ color: glowColor });

        const floor = new THREE.Mesh(new RoundedBoxGeometry(m.width, 0.02, m.depth, 2, 0.008), facadeMat.clone());
        floor.position.y = 0.01;
        group.add(floor);

        const wallDepth = m.depth * 0.9;
        const wall = new THREE.Mesh(new RoundedBoxGeometry(m.width, m.height, wallDepth, 2, 0.012), facadeMat);
        wall.position.set(0, 0.02 + m.height / 2, -m.depth * 0.05);
        group.add(wall);

        const roof = new THREE.Mesh(new RoundedBoxGeometry(m.width * 1.08, 0.025, m.depth * 0.98, 2, 0.01), roofMat);
        roof.position.y = 0.02 + m.height + 0.013;
        group.add(roof);

        const frontZ = wall.position.z + wallDepth / 2 + 0.002;
        const cols = m.windowCols;
        const winW = (m.width * 0.64) / cols;
        for (let i = 0; i < cols; i++) {
            const wx = -m.width * 0.32 + winW * 0.5 + i * ((m.width * 0.64) / cols);
            const frame = new THREE.Mesh(new THREE.BoxGeometry(winW * 0.86, m.height * 0.42, 0.014), trimMat);
            frame.position.set(wx, 0.02 + m.height * 0.56, frontZ);
            group.add(frame);
            const glass = new THREE.Mesh(new THREE.PlaneGeometry(winW * 0.7, m.height * 0.3), glassMat);
            glass.position.set(wx, 0.02 + m.height * 0.56, frontZ + 0.009);
            group.add(glass);
            const glow = new THREE.Mesh(new THREE.PlaneGeometry(winW * 0.58, m.height * 0.24), glowMat);
            glow.position.set(wx, 0.02 + m.height * 0.56, frontZ + 0.006);
            group.add(glow);
        }

        if (m.balcony) {
            const bslab = new THREE.Mesh(new RoundedBoxGeometry(m.width * 0.52, 0.018, 0.14, 2, 0.006), trimMat);
            bslab.position.set(0, 0.02 + m.height * 0.3, frontZ + 0.08);
            group.add(bslab);
            const postCount = 5;
            for (let i = 0; i < postCount; i++) {
                const px = -m.width * 0.22 + (m.width * 0.44) * (i / (postCount - 1));
                const post = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.09, 6), trimMat);
                post.position.set(px, 0.02 + m.height * 0.3 + 0.054, frontZ + 0.14);
                group.add(post);
            }
            const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, m.width * 0.46, 6), trimMat);
            topRail.rotation.z = Math.PI / 2;
            topRail.position.set(0, 0.02 + m.height * 0.3 + 0.1, frontZ + 0.14);
            group.add(topRail);
        }

        if (m.ground === 'garden') {
            const patch = new THREE.Mesh(new THREE.CircleGeometry(m.width * 0.5, 24), new THREE.MeshStandardMaterial({ color: 0x3e5c3f, roughness: 1 }));
            patch.rotation.x = -Math.PI / 2;
            patch.position.set(m.width * 0.5, 0.001, m.depth * 0.42);
            group.add(patch);
            for (let i = 0; i < 4; i++) {
                const shrub = new THREE.Mesh(new THREE.SphereGeometry(0.024 + Math.random() * 0.012, 8, 8), new THREE.MeshStandardMaterial({ color: 0x33502f, roughness: 1 }));
                shrub.position.set(m.width * 0.32 + Math.random() * m.width * 0.4, 0.026, m.depth * 0.26 + Math.random() * 0.26);
                group.add(shrub);
            }
        }

        const light = new THREE.PointLight(glowColor, 0.35, 0.6);
        light.position.set(0, 0.02 + m.height + 0.08, frontZ + 0.1);
        group.add(light);

        group.traverse((o) => {
            if (o.isMesh) {
                o.castShadow = true;
                o.receiveShadow = true;
            }
        });
        group.scale.setScalar(0.0001);
        group.position.set(UNIT_X, PAGE_Y, 0);
        scene.add(group);
        return group;
    }

    const houses = { loft: buildGenericHouse('loft'), studio: buildGenericHouse('studio'), family: buildGenericHouse('family') };

    const shadowTexture = (() => {
        const size = 256;
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const ctx = c.getContext('2d');
        const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        g.addColorStop(0, 'rgba(0,0,0,0.55)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
        return new THREE.CanvasTexture(c);
    })();
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, opacity: 0, depthWrite: false });
    const shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.set(UNIT_X, PAGE_Y + 0.001, 0);
    scene.add(shadowMesh);

    function houseScaleFor(stageIdx, seg, localT) {
        if (stageIdx === seg) return clamp(1 - localT / 0.3);
        if (stageIdx === seg + 1) return Math.max(0, easeOutBack(clamp((localT - 0.5) / 0.5)));
        return 0;
    }

    // =========================
    // SEGMENT CONTENT SWITCHING (only runs when crossing a stage boundary)
    // =========================
    let currentFlippedTex = null;
    let activeSeg = -1;
    function applySegment(seg) {
        const fromIdx = seg;
        const toIdx = seg + 1;
        leftMat.map = leftTextures[fromIdx];
        leftMat.needsUpdate = true;
        rightMat.map = rightTextures[toIdx];
        rightMat.needsUpdate = true;
        turnFrontMat.map = rightTextures[fromIdx];
        turnFrontMat.needsUpdate = true;
        if (currentFlippedTex) currentFlippedTex.dispose();
        currentFlippedTex = leftTextures[toIdx].clone();
        currentFlippedTex.wrapS = THREE.RepeatWrapping;
        currentFlippedTex.repeat.x = -1;
        currentFlippedTex.offset.x = 1;
        currentFlippedTex.needsUpdate = true;
        turnBackMat.map = currentFlippedTex;
        turnBackMat.needsUpdate = true;
    }

    // =========================
    // SCROLL → PROGRESS
    // =========================
    function rawScrollFraction() {
        const range = Math.max(1, heroSection.offsetHeight - stickyEl.offsetHeight);
        return clamp(-heroSection.getBoundingClientRect().top / range);
    }

    let position = 0;
    let snapTimer = null;
    function scheduleSnap() {
        if (reducedMotion) return;
        clearTimeout(snapTimer);
        snapTimer = setTimeout(snapToNearestStage, 140);
    }
    function snapToNearestStage() {
        const target = clamp((rawScrollFraction() - INSERTION) / (1 - INSERTION));
        if (target <= 0.001 || target >= 0.999) return;
        const raw = target * SEGMENTS;
        const nearest = Math.round(raw);
        if (Math.abs(raw - nearest) < 0.05) return;
        const nearestNormalized = nearest / SEGMENTS;
        const nearestRawScroll = INSERTION + nearestNormalized * (1 - INSERTION);
        const range = Math.max(1, heroSection.offsetHeight - stickyEl.offsetHeight);
        const heroTopDoc = heroSection.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: heroTopDoc + nearestRawScroll * range, behavior: 'smooth' });
    }
    function paintChapters(chapterPosition) {
        chapters.forEach((chapter, index) => {
            const offset = index - chapterPosition;
            // Narrow transition band: each chapter holds full clarity across most of
            // its scroll range, and only crosses its neighbour briefly in between.
            const fade = clamp((Math.abs(offset) - 0.08) / 0.3);
            const opacity = 1 - fade * fade * (3 - 2 * fade);
            const blur = reducedMotion ? 0 : fade * 6;
            chapter.style.opacity = opacity;
            chapter.style.filter = blur ? `blur(${blur.toFixed(2)}px)` : 'none';
            chapter.style.transform = reducedMotion
                ? 'none'
                : `translateY(${clamp(offset, -1, 1) * 30}px) scale(${1 - fade * 0.04})`;
            chapter.inert = index !== Math.round(chapterPosition);
        });
    }

    window.addEventListener('scroll', scheduleSnap, { passive: true });
    cueBtn?.addEventListener('click', () => {
        window.scrollBy({ top: stickyEl.offsetHeight * 0.65, behavior: reducedMotion ? 'instant' : 'smooth' });
    });

    // =========================
    // CAMERA FIT
    // =========================
    let baseCameraY = 0;
    function fit() {
        const w = Math.max(1, viewport.clientWidth);
        const h = Math.max(1, viewport.clientHeight);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        const narrow = w / h < 0.85;
        const radius = narrow ? TUNE.radius * 1.28 : TUNE.radius;
        const polar = narrow ? TUNE.polar - 0.1 : TUNE.polar;
        const offset = new THREE.Vector3().setFromSphericalCoords(radius, polar, TUNE.azimuth);
        camera.position.copy(cameraTarget).add(offset);
        camera.lookAt(cameraTarget);
        camera.updateProjectionMatrix();
        baseCameraY = camera.position.y;
    }
    if ('ResizeObserver' in window) {
        new ResizeObserver(fit).observe(viewport);
    } else {
        window.addEventListener('resize', fit);
    }

    // =========================
    // RENDER LOOP
    // =========================
    let heroVisible = true;
    if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver(([entry]) => { heroVisible = entry.isIntersecting; }, { threshold: 0 });
        io.observe(heroSection);
    }

    async function boot() {
        try {
            await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))]);
        } catch (err) {
            /* fonts best-effort; page still renders with fallback fonts */
        }
        leftTextures = STAGES.map((stage, i) => makePageTexture(renderPage(i, 'right')));
        rightTextures = STAGES.map((stage, i) => makePageTexture(renderPage(i, 'left')));
        coverTexture = makeCoverTexture();
        cover.material.map = coverTexture;
        cover.material.needsUpdate = true;
        leftMat.map = leftTextures[0];
        rightMat.map = rightTextures[0];
        leftMat.needsUpdate = rightMat.needsUpdate = true;
        applySegment(0);
        activeSeg = 0;
        updateTurnGeometry(0);
        fit();

        renderer.setAnimationLoop((time) => {
            if (!heroVisible) return;

            const target = clamp(rawScrollFraction());
            position = reducedMotion || Math.abs(position - target) < 0.0004 ? target : position + (target - position) * 0.18;
            if (cueBtn) cueBtn.style.opacity = position > 0.001 ? '0' : '1';

            const storyT = clamp((position - INSERTION) / (1 - INSERTION));
            const raw = storyT * SEGMENTS;
            const seg = Math.min(SEGMENTS - 1, Math.floor(raw));
            const localT = clamp(raw - seg);
            paintChapters(raw);

            if (seg !== activeSeg) {
                applySegment(seg);
                activeSeg = seg;
            }
            updateTurnGeometry(localT);

            let shadowScale = 0;
            STAGES.forEach((stage, idx) => {
                if (!stage.house) return;
                const s = houseScaleFor(idx, seg, localT);
                const group = houses[stage.house];
                group.scale.setScalar(Math.max(0.0001, s));
                group.rotation.x = (1 - Math.min(1, s * 1.6)) * -0.16;
                shadowScale = Math.max(shadowScale, s);
            });
            shadowMesh.scale.setScalar(Math.max(0.0001, shadowScale));
            shadowMat.opacity = Math.min(0.5, shadowScale) * 0.5;

            if (!reducedMotion) {
                camera.position.y = baseCameraY + Math.sin(time * 0.0005) * 0.012;
            }

            renderer.render(scene, camera);
        });

        requestAnimationFrame(() => loadingEl?.classList.add('is-hidden'));
    }

    boot();
})();
