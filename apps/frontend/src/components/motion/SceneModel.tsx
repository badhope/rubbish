import { useEffect, useRef } from 'react'

import { useSceneTheme } from '@/components/theme-provider'
import { hexNumber, rgba, sceneColors, tint } from '@/lib/scene-theme'

export type SceneModelVariant = 'archive' | 'book' | 'planet' | 'quill' | 'medal' | 'orb'

const CAMERA: Record<SceneModelVariant, [number, number, number]> = {
  archive: [0, 0.55, 7.3],
  book: [0, 1.02, 5.05],
  planet: [0, 0.2, 6.2],
  quill: [0, 0.65, 5.3],
  medal: [0, 0.15, 4.9],
  orb: [0, 0.25, 5.2],
}

/**
 * 轻量、可复用的真实 3D 场景模型：按页面主题生成不同的 WebGL 模型，
 * 懒加载 three.js；离屏/后台自动暂停，触屏降低粒子和 DPR，减少动态效果时渲染静帧。
 */
export default function SceneModel({ variant, label }: { variant: SceneModelVariant; label?: string }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const { palette, resolvedTheme } = useSceneTheme()

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    // 被 CSS 在小屏隐藏的展位不创建 WebGL 上下文，也不加载 three.js。
    const probe = host.getBoundingClientRect()
    if (probe.width < 4 || probe.height < 4 || getComputedStyle(host).display === 'none') return
    let cancelled = false
    let dispose = () => {}

    void (async () => {
      try {
        const THREE = await import('three')
        if (cancelled || !host) return

        const C = sceneColors(palette, resolvedTheme)
        const A = hexNumber(C.accent)
        const A2 = hexNumber(C.accent2)
        const G = hexNumber(C.gold)
        const L = hexNumber(C.light)
        const INK = hexNumber(C.ink)
        const WARM_WHITE = hexNumber(tint(C.gold, 0.55))
        const PALE_GOLD = hexNumber(tint(C.gold, 0.35))
        const GLASS_EMISSIVE = A2

        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        const compact = window.innerWidth < 760
        const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches
        const size = () => ({
          w: Math.max(1, host.clientWidth),
          h: Math.max(1, host.clientHeight),
        })

        let renderer: InstanceType<typeof THREE.WebGLRenderer>
        try {
          renderer = new THREE.WebGLRenderer({
            alpha: true,
            antialias: !compact && (window.devicePixelRatio || 1) < 2,
            powerPreference: compact ? 'default' : 'high-performance',
          })
        } catch {
          return
        }
        renderer.setClearColor(0x000000, 0)
        renderer.outputColorSpace = THREE.SRGBColorSpace
        renderer.toneMapping = THREE.ACESFilmicToneMapping
        renderer.toneMappingExposure = variant === 'book' ? 0.9 : 1.05
        renderer.domElement.setAttribute('aria-hidden', 'true')
        renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;'
        host.appendChild(renderer.domElement)

        const geometries: InstanceType<typeof THREE.BufferGeometry>[] = []
        const materials: InstanceType<typeof THREE.Material>[] = []
        const textures: InstanceType<typeof THREE.Texture>[] = []
        const trackGeo = <G extends { dispose(): void }>(g: G) => {
          geometries.push(g as unknown as InstanceType<typeof THREE.BufferGeometry>)
          return g
        }
        const trackMat = <M extends InstanceType<typeof THREE.Material>>(m: M) => {
          materials.push(m)
          return m
        }
        const trackTex = <X extends InstanceType<typeof THREE.Texture>>(x: X) => {
          textures.push(x)
          return x
        }
        const canvasTex = (
          w: number,
          h: number,
          draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
          srgb = true,
        ) => {
          const canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          const ctx = canvas.getContext('2d')
          if (ctx) draw(ctx, w, h)
          const tex = trackTex(new THREE.CanvasTexture(canvas))
          if (srgb) tex.colorSpace = THREE.SRGBColorSpace
          tex.anisotropy = compact ? 1 : 4
          return tex
        }
        const radialTex = (stops: [number, string][]) =>
          canvasTex(256, 256, (ctx, w, h) => {
            const grad = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2)
            for (const [offset, color] of stops) grad.addColorStop(offset, color)
            ctx.fillStyle = grad
            ctx.fillRect(0, 0, w, h)
          })

        const glowTex = radialTex([
          [0, rgba(tint(C.accent, 0.6), 0.95)],
          [0.24, rgba(C.accent2, 0.44)],
          [0.6, rgba(C.accent, 0.14)],
          [1, rgba(C.accent, 0)],
        ])
        const warmGlowTex = radialTex([
          [0, rgba(tint(C.gold, 0.55), 0.86)],
          [0.34, rgba(C.gold, 0.28)],
          [1, rgba(C.gold, 0)],
        ])

        const scene = new THREE.Scene()
        const textureBase = import.meta.env.BASE_URL || '/'
        const loadTexture = (name: string, repeat?: [number, number]) => {
          const tex = trackTex(new THREE.TextureLoader().load(`${textureBase}textures/${name}.webp`))
          tex.colorSpace = THREE.SRGBColorSpace
          tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
          if (repeat) {
            tex.wrapS = THREE.RepeatWrapping
            tex.wrapT = THREE.RepeatWrapping
            tex.repeat.set(repeat[0], repeat[1])
          }
          return tex
        }
        const envTexture = trackTex(new THREE.TextureLoader().load(`${textureBase}textures/archive-env.webp`))
        envTexture.mapping = THREE.EquirectangularReflectionMapping
        envTexture.colorSpace = THREE.SRGBColorSpace
        scene.environment = envTexture
        scene.environmentIntensity = 0.55
        const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 64)
        const cam = CAMERA[variant]
        camera.position.set(cam[0], cam[1], cam[2])
        camera.lookAt(0, 0, 0)

        const addGlow = (x: number, y: number, z: number, scale: number, warm = false, opacity = 0.58) => {
          const mat = trackMat(new THREE.SpriteMaterial({
            map: warm ? warmGlowTex : glowTex,
            color: warm ? WARM_WHITE : L,
            transparent: true,
            opacity,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }))
          const sprite = new THREE.Sprite(mat)
          sprite.position.set(x, y, z)
          sprite.scale.setScalar(scale)
          scene.add(sprite)
          return sprite
        }

        const glassMat = (color: number, opacity = 0.34, emissive = GLASS_EMISSIVE, emissiveIntensity = 0.32) =>
          trackMat(new THREE.MeshPhysicalMaterial({
            color,
            roughness: 0.08,
            metalness: 0.16,
            clearcoat: 1,
            clearcoatRoughness: 0.05,
            transparent: true,
            opacity,
            emissive,
            emissiveIntensity,
            envMapIntensity: 1.25,
            side: THREE.DoubleSide,
          }))
        const goldMat = (color = G, emissiveIntensity = 0.32) =>
          trackMat(new THREE.MeshStandardMaterial({
            color,
            metalness: 0.96,
            roughness: 0.22,
            emissive: 0x4a3414,
            emissiveIntensity,
            envMapIntensity: 1.15,
          }))
        const creamMat = (map?: InstanceType<typeof THREE.Texture>) =>
          trackMat(new THREE.MeshStandardMaterial({
            color: map ? 0xffffff : 0xf4ead4,
            map,
            bumpMap: compact ? undefined : map,
            bumpScale: compact ? 0 : map ? 0.018 : 0,
            roughness: 0.8,
            metalness: 0.02,
            emissive: 0x3a2f1c,
            emissiveIntensity: 0.06,
            side: THREE.DoubleSide,
          }))
        const marbleMat = (map: InstanceType<typeof THREE.Texture>) =>
          trackMat(new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            map,
            bumpMap: compact ? undefined : map,
            bumpScale: compact ? 0 : 0.028,
            roughness: 0.2,
            metalness: 0.3,
            clearcoat: 0.8,
            clearcoatRoughness: 0.14,
            envMapIntensity: 1.1,
          }))
        const ornateGoldMat = (map: InstanceType<typeof THREE.Texture>) =>
          trackMat(new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map,
            bumpMap: compact ? undefined : map,
            bumpScale: compact ? 0 : 0.032,
            metalness: 0.96,
            roughness: 0.24,
            emissive: 0x4a3414,
            emissiveIntensity: 0.26,
            envMapIntensity: 1.2,
          }))
        const atlasMat = (map: InstanceType<typeof THREE.Texture>, opacity = 1, emissiveIntensity = 0.7) =>
          trackMat(new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map,
            emissiveMap: map,
            emissive: A,
            emissiveIntensity,
            roughness: 0.32,
            metalness: 0.18,
            transparent: opacity < 1,
            opacity,
            side: THREE.DoubleSide,
          }))
        const addEdges = (
          parent: InstanceType<typeof THREE.Object3D>,
          geometry: InstanceType<typeof THREE.BufferGeometry>,
          color = L,
          opacity = 0.42,
        ) => {
          const edges = new THREE.LineSegments(
            trackGeo(new THREE.EdgesGeometry(geometry as unknown as ConstructorParameters<typeof THREE.EdgesGeometry>[0])),
            trackMat(new THREE.LineBasicMaterial({ color, transparent: true, opacity })),
          )
          parent.add(edges)
          return edges
        }
        const addOrbitRing = (
          parent: InstanceType<typeof THREE.Object3D>,
          radius: number,
          tube: number,
          color: number,
          tilt: [number, number, number] = [1.1, 0.15, 0.3],
          material?: InstanceType<typeof THREE.MeshStandardMaterial>,
        ) => {
          const mesh = new THREE.Mesh(
            trackGeo(new THREE.TorusGeometry(radius, tube, 14, 128)),
            material ?? goldMat(color),
          )
          mesh.rotation.set(tilt[0], tilt[1], tilt[2])
          parent.add(mesh)
          return mesh
        }
        const addStars = (
          parent: InstanceType<typeof THREE.Object3D>,
          count: number,
          color: number,
          pointSize: number,
          radius: number,
          height: number,
        ) => {
          const positions = new Float32Array(count * 3)
          for (let i = 0; i < count; i += 1) {
            const a = (i / count) * Math.PI * 2 * 5.7 + i * 0.73
            const r = radius * (0.6 + ((i * 41) % 100) / 220)
            positions[i * 3] = Math.cos(a) * r
            positions[i * 3 + 1] = (Math.sin(i * 2.31) * 0.5 + 0.1) * height
            positions[i * 3 + 2] = Math.sin(a) * r * 0.55 - 0.6
          }
          const geo = trackGeo(new THREE.BufferGeometry())
          geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
          const points = new THREE.Points(
            geo,
            trackMat(new THREE.PointsMaterial({
              color,
              size: pointSize,
              transparent: true,
              opacity: 0.78,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
              sizeAttenuation: true,
            })),
          )
          parent.add(points)
          return points
        }
        // shared lighting
        scene.add(new THREE.AmbientLight(hexNumber(tint(C.accent, 0.62)), 0.95))
        const key = new THREE.DirectionalLight(WARM_WHITE, variant === 'book' ? 1.35 : 2.1)
        key.position.set(-2.4, 4.8, 4.4)
        scene.add(key)
        const warm = new THREE.PointLight(G, 22, 12, 1.8)
        warm.position.set(2.4, 1.9, 2.2)
        scene.add(warm)
        const core = new THREE.PointLight(A, 26, 10, 1.8)
        core.position.set(-0.4, 0.4, 1.6)
        scene.add(core)
        const rim = new THREE.PointLight(A2, 16, 12, 1.8)
        rim.position.set(-2.4, 1.4, -2.6)
        scene.add(rim)

        const world = new THREE.Group()
        scene.add(world)
        let update: (elapsed: number, dt: number, px: number, py: number) => void = () => {}

        // ─────────────────────────────────────────────────────────────
        // 01 · 档案馆：玻璃档案匣 + 悬浮手稿 + 印章晶体
        // ─────────────────────────────────────────────────────────────
        if (variant === 'archive') {
          addGlow(0, 0.2, -0.8, 5.0, false, 0.55)
          addGlow(1.5, 1.2, -1.2, 2.8, true, 0.5)

          const pedestal = new THREE.Group()
          world.add(pedestal)
          const baseMat = marbleMat(loadTexture('marble'))
          const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.55, 1.75, 0.16, 56)), baseMat)
          base.position.y = -1.38
          pedestal.add(base)
          const step = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.28, 1.4, 0.12, 56)), baseMat)
          step.position.y = -1.23
          pedestal.add(step)
          const stage = new THREE.Mesh(
            trackGeo(new THREE.CylinderGeometry(1.08, 1.16, 0.08, 56)),
            glassMat(A, 0.42, A2, 0.3),
          )
          stage.position.y = -1.15
          pedestal.add(stage)
          addOrbitRing(pedestal, 1.68, 0.03, G, [Math.PI / 2, 0, 0])
          addOrbitRing(pedestal, 1.42, 0.012, A2, [Math.PI / 2, 0, 0], glassMat(A2, 0.6, A2, 0.42))

          const paperTex = loadTexture('manuscript')
          const stack = new THREE.Group()
          stack.position.y = -0.95
          world.add(stack)
          const slabs: { group: InstanceType<typeof THREE.Group>; baseY: number; phase: number; tilt: number }[] = []
          const slabCount = 5
          const bracketMat = ornateGoldMat(loadTexture('gold-filigree', [2, 2]))
          for (let i = 0; i < slabCount; i += 1) {
            const group = new THREE.Group()
            const shade = i % 2 === 0 ? A : A2
            const glass = new THREE.Mesh(
              trackGeo(new THREE.BoxGeometry(1.62, 0.12, 1.08)),
              glassMat(shade, 0.3 - i * 0.02, A2, 0.24),
            )
            group.add(glass)
            addEdges(group, glass.geometry, L, 0.5)
            const sheet = new THREE.Mesh(
              trackGeo(new THREE.PlaneGeometry(1.38, 0.9)),
              creamMat(paperTex),
            )
            sheet.rotation.x = -Math.PI / 2
            sheet.position.y = 0.068
            group.add(sheet)
            for (const sx of [-1, 1]) {
              for (const sz of [-1, 1]) {
                const barX = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.25, 0.035, 0.045)), bracketMat)
                barX.position.set(sx * 0.7, 0.074, sz * 0.47)
                group.add(barX)
                const barZ = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.045, 0.035, 0.22)), bracketMat)
                barZ.position.set(sx * 0.79, 0.074, sz * 0.39)
                group.add(barZ)
              }
            }
            const clasp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.055, 0.07)), bracketMat)
            clasp.position.set(0, 0.02, 0.56)
            group.add(clasp)
            const baseY = i * 0.34
            group.position.set((i % 3 - 1) * 0.045, baseY, ((i * 2) % 3 - 1) * 0.04)
            group.rotation.y = (i - 2) * 0.075
            stack.add(group)
            slabs.push({ group, baseY, phase: i * 0.9, tilt: (i - 2) * 0.075 })
          }

          // floating manuscript card
          const card = new THREE.Group()
          const cardMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.9, 0.64)), creamMat(paperTex))
          card.add(cardMesh)
          const cardEdge = addEdges(card, cardMesh.geometry, G, 0.8)
          cardEdge.position.z = 0.004
          card.position.set(0.55, 1.42, 0.35)
          card.rotation.set(-0.28, -0.24, 0.12)
          world.add(card)

          const seal = new THREE.Group()
          const crystal = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.34, 0)), atlasMat(loadTexture('star-atlas'), 0.94, 0.8))
          seal.add(crystal)
          const crystalWire = new THREE.LineSegments(
            trackGeo(new THREE.EdgesGeometry(trackGeo(new THREE.OctahedronGeometry(0.36, 0)))),
            trackMat(new THREE.LineBasicMaterial({ color: L, transparent: true, opacity: 0.86 })),
          )
          seal.add(crystalWire)
          const sealRing = addOrbitRing(seal, 0.52, 0.022, G, [1.2, 0.2, 0.45])
          seal.position.set(-0.95, 1.34, 0.55)
          world.add(seal)

          const ringA = addOrbitRing(world, 1.72, 0.032, G, [1.16, 0.16, 0.4])
          const ringB = addOrbitRing(world, 1.95, 0.015, A2, [1.38, -0.18, -0.32], glassMat(A2, 0.72, A2, 0.45))
          const moons: { mesh: InstanceType<typeof THREE.Mesh>; radius: number; speed: number; phase: number; y: number }[] = []
          for (const [r, speed, phase, y, col, s] of [
            [1.72, 0.42, 0.4, 0.12, G, 0.06],
            [1.95, -0.33, 2.2, -0.18, A2, 0.05],
            [1.72, 0.42, 3.4, 0.12, PALE_GOLD, 0.045],
          ] as const) {
            const moon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(s, 16, 16)), trackMat(new THREE.MeshBasicMaterial({ color: col })))
            world.add(moon)
            moons.push({ mesh: moon, radius: r, speed, phase, y })
          }

          const stars = addStars(world, compact ? 44 : 86, A, 0.034, 4.6, 1.2)
          addStars(world, compact ? 22 : 42, G, 0.042, 4.2, 1.0)

          update = (elapsed, _dt, px, py) => {
            world.position.y = Math.sin(elapsed * 0.55) * 0.045
            stack.rotation.y = Math.sin(elapsed * 0.22) * 0.2 + px * 0.16
            stack.rotation.x = py * 0.045
            slabs.forEach((slab) => {
              const spread = Math.sin(elapsed * 0.5 + slab.phase) * 0.035
              slab.group.position.y = slab.baseY + spread
              slab.group.rotation.y = slab.tilt + Math.sin(elapsed * 0.28 + slab.phase) * 0.025
            })
            card.position.y = 1.42 + Math.sin(elapsed * 0.72) * 0.09
            card.rotation.z = 0.12 + Math.sin(elapsed * 0.4) * 0.06
            seal.position.y = 1.34 + Math.sin(elapsed * 0.9 + 1.2) * 0.07
            seal.rotation.y = elapsed * 0.35
            sealRing.rotation.z = elapsed * 0.4
            crystal.rotation.x = Math.sin(elapsed * 0.5) * 0.18
            ringA.rotation.z = 0.4 + elapsed * 0.09
            ringB.rotation.z = -0.32 - elapsed * 0.065
            moons.forEach((moon) => {
              const a = elapsed * moon.speed + moon.phase
              moon.mesh.position.set(Math.cos(a) * moon.radius, moon.y + Math.sin(a * 1.3) * 0.18, Math.sin(a) * moon.radius * 0.52)
            })
            stars.rotation.y = elapsed * 0.016
            core.intensity = 24 + Math.sin(elapsed * 1.5) * 5
            warm.intensity = 20 + Math.sin(elapsed * 0.9 + 1) * 4
          }
        }

        // ─────────────────────────────────────────────────────────────
        // 02 · 阅读：玻璃温室里的悬浮打开的书、翻页与飘起纸笺
        // ─────────────────────────────────────────────────────────────
        if (variant === 'book') {
          addGlow(0, -0.15, -1.1, 5.6, false, 0.5)
          addGlow(1.3, 0.9, -0.9, 2.8, true, 0.55)

          const paperTex = loadTexture('manuscript')
          const leatherTex = loadTexture('leather')
          const book = new THREE.Group()
          book.position.y = -0.1
          world.add(book)

          const leather = trackMat(new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: leatherTex,
            bumpMap: compact ? undefined : leatherTex,
            bumpScale: compact ? 0 : 0.036,
            metalness: 0.18,
            roughness: 0.55,
            emissive: A2,
            emissiveIntensity: 0.12,
            envMapIntensity: 0.85,
          }))
          const cover = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.75, 0.09, 1.95)), leather)
          cover.position.y = -0.18
          book.add(cover)
          addEdges(book, cover.geometry, G, 0.7).position.y = -0.18
          const spine = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 1.95, 24)), leather)
          spine.rotation.x = Math.PI / 2
          spine.position.set(0, -0.1, 0)
          book.add(spine)
          const spineBand = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.17, 0.018, 8, 32)), goldMat())
          spineBand.rotation.y = Math.PI / 2
          spineBand.position.set(0, -0.1, 0)
          book.add(spineBand)

          for (const side of [-1, 1]) {
            for (let i = 0; i < 4; i += 1) {
              const page = new THREE.Mesh(
                trackGeo(new THREE.BoxGeometry(1.26 - i * 0.025, 0.045, 1.78 - i * 0.04)),
                creamMat(i === 3 ? paperTex : undefined),
              )
              page.position.set(side * (0.68 + i * 0.008), -0.08 + i * 0.048, 0)
              page.rotation.z = side * (0.045 + i * 0.014)
              book.add(page)
            }
            const coverSide = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.34, 0.06, 1.92)), leather)
            coverSide.position.set(side * 0.72, -0.18, 0)
            coverSide.rotation.z = side * 0.03
            book.add(coverSide)
          }

          // Gold ribbon bookmark
          const ribbon = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.11, 0.95)), goldMat(G))
          ribbon.position.set(0.12, -0.12, 1.02)
          ribbon.rotation.x = Math.PI / 2
          ribbon.rotation.y = 0.12
          book.add(ribbon)

          // Two animated turning leaves hinged at the spine
          const curvedPage = (() => {
            const geo = trackGeo(new THREE.PlaneGeometry(1.16, 1.62, 14, 6))
            const pos = geo.attributes.position
            for (let i = 0; i < pos.count; i += 1) {
              const x = pos.getX(i)
              const t = x / 1.16 + 0.5
              pos.setZ(i, Math.sin(Math.min(1, Math.max(0, t)) * Math.PI) * 0.11)
            }
            geo.computeVertexNormals()
            return geo
          })()
          const leaves: { pivot: InstanceType<typeof THREE.Group>; phase: number }[] = []
          for (const [phase, flip] of [[0, false], [2.2, true]] as const) {
            const pivot = new THREE.Group()
            const leaf = new THREE.Mesh(curvedPage, creamMat(paperTex))
            leaf.position.x = 0.58
            leaf.rotation.x = -Math.PI / 2
            leaf.rotation.z = 0.04
            pivot.add(leaf)
            pivot.position.y = 0.2
            pivot.rotation.z = flip ? 0 : 0
            if (flip) pivot.rotation.y = Math.PI
            book.add(pivot)
            leaves.push({ pivot, phase })
          }

          // Floating loose pages
          const loose: { mesh: InstanceType<typeof THREE.Mesh>; base: InstanceType<typeof THREE.Vector3>; phase: number }[] = []
          for (let i = 0; i < 5; i += 1) {
            const page = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.55, 0.72)), creamMat(paperTex))
            const base = new THREE.Vector3(-1.55 + i * 0.78, 0.95 + (i % 2) * 0.38, -0.55 + (i % 3) * 0.42)
            page.position.copy(base)
            page.rotation.set(-0.25 + i * 0.1, 0.3 * (i - 2), 0.1 * (i - 1))
            world.add(page)
            loose.push({ mesh: page, base, phase: i * 1.1 })
          }

          const ring = addOrbitRing(world, 1.88, 0.022, G, [1.18, 0.22, 0.36])
          const ring2 = addOrbitRing(world, 2.12, 0.012, A2, [1.38, -0.16, -0.28], glassMat(A2, 0.7, A2, 0.45))
          const floatingQuillCore = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.17, 0)), glassMat(WARM_WHITE, 0.8, G, 0.8))
          floatingQuillCore.position.set(1.4, 0.88, 0.55)
          world.add(floatingQuillCore)
          const stars = addStars(world, compact ? 36 : 64, G, 0.032, 4.2, 0.9)

          update = (elapsed, _dt, px, py) => {
            world.position.y = Math.sin(elapsed * 0.5) * 0.045
            book.rotation.y = Math.sin(elapsed * 0.22) * 0.13 + px * 0.16
            book.rotation.x = 0.04 + py * 0.035
            book.rotation.z = Math.sin(elapsed * 0.3) * 0.015
            leaves.forEach((leaf, i) => {
              const cycle = (elapsed * 0.16 + leaf.phase) % 1
              const arc = Math.sin(cycle * Math.PI)
              leaf.pivot.rotation.y = (i === 1 ? Math.PI : 0) + (i === 1 ? -1 : 1) * arc * 2.55
            })
            loose.forEach((page) => {
              page.mesh.position.y = page.base.y + Math.sin(elapsed * 0.68 + page.phase) * 0.1
              page.mesh.rotation.y += 0.0025
              page.mesh.rotation.z = Math.sin(elapsed * 0.42 + page.phase) * 0.08
            })
            ring.rotation.z = 0.36 + elapsed * 0.075
            ring2.rotation.z = -0.28 - elapsed * 0.052
            floatingQuillCore.position.y = 0.88 + Math.sin(elapsed * 0.9) * 0.07
            floatingQuillCore.rotation.y = elapsed * 0.5
            stars.rotation.y = elapsed * 0.015
            core.intensity = 22 + Math.sin(elapsed * 1.3) * 4
          }
        }

        // ─────────────────────────────────────────────────────────────
        // 03 · 社区：真实 3D 环星（程序化星球纹理 + 星环 + 卫星）
        // ─────────────────────────────────────────────────────────────
        if (variant === 'planet') {
          addGlow(0, 0, -1.6, 5.6, false, 0.42)
          addGlow(1.4, 1.2, -1.4, 3.0, true, 0.45)

          const system = new THREE.Group()
          system.rotation.set(0.18, 0, -0.24)
          world.add(system)

          const planetTex = loadTexture('nebula')
          const planet = new THREE.Mesh(
            trackGeo(new THREE.SphereGeometry(1.12, 64, 48)),
            trackMat(new THREE.MeshStandardMaterial({
              map: planetTex,
              bumpMap: compact ? undefined : planetTex,
              bumpScale: compact ? 0 : 0.015,
              roughness: 0.56,
              metalness: 0.12,
              emissive: A,
              emissiveIntensity: 0.26,
              envMapIntensity: 0.8,
            })),
          )
          system.add(planet)

          const cloudTex = canvasTex(1024, 512, (ctx, w, h) => {
            ctx.clearRect(0, 0, w, h)
            for (let i = 0; i < 46; i += 1) {
              const x = (i * 211) % w
              const y = (i * 113) % h
              const rx = 70 + (i % 4) * 42
              const ry = 15 + (i % 3) * 9
              const grad = ctx.createRadialGradient(x, y, 0, x, y, rx)
              grad.addColorStop(0, rgba(C.light, 0.38))
              grad.addColorStop(0.55, rgba(C.accent2, 0.14))
              grad.addColorStop(1, rgba(C.accent2, 0))
              ctx.fillStyle = grad
              ctx.beginPath()
              ctx.ellipse(x, y, rx, ry, (i % 5) * 0.2, 0, Math.PI * 2)
              ctx.fill()
            }
          })
          const clouds = new THREE.Mesh(
            trackGeo(new THREE.SphereGeometry(1.135, 48, 36)),
            trackMat(new THREE.MeshStandardMaterial({
              map: cloudTex,
              transparent: true,
              opacity: 0.72,
              depthWrite: false,
              roughness: 1,
            })),
          )
          system.add(clouds)

          const atmoMat = trackMat(new THREE.ShaderMaterial({
            uniforms: { uColor: { value: new THREE.Color(C.accent) } },
            vertexShader: `
              varying vec3 vN;
              varying vec3 vV;
              void main() {
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                vN = normalize(normalMatrix * normal);
                vV = normalize(-mv.xyz);
                gl_Position = projectionMatrix * mv;
              }
            `,
            fragmentShader: `
              uniform vec3 uColor;
              varying vec3 vN;
              varying vec3 vV;
              void main() {
                float rim = pow(1.0 - max(dot(normalize(vN), normalize(vV)), 0.0), 2.6);
                gl_FragColor = vec4(uColor, rim * 0.68);
              }
            `,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }))
          const atmosphere = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1.19, 48, 36)), atmoMat)
          system.add(atmosphere)

          const ringTex = canvasTex(512, 512, (ctx, w, h) => {
            ctx.clearRect(0, 0, w, h)
            const cx = w / 2
            const cy = h / 2
            for (let i = 0; i < 90; i += 1) {
              const r = 140 + i * 1.28
              ctx.strokeStyle = i % 4 === 0
                ? rgba(C.gold, 0.16 + (i % 5) * 0.05)
                : i % 5 === 0
                  ? rgba(C.accent2, 0.12 + (i % 3) * 0.05)
                  : rgba(C.light, 0.04 + (i % 4) * 0.025)
              ctx.lineWidth = 1.2 + (i % 5) * 0.35
              ctx.beginPath()
              ctx.arc(cx, cy, r, 0, Math.PI * 2)
              ctx.stroke()
            }
          })
          const ringMat = trackMat(new THREE.MeshBasicMaterial({
            map: ringTex,
            transparent: true,
            opacity: 0.9,
            side: THREE.DoubleSide,
            depthWrite: false,
          }))
          const ringSystem = new THREE.Group()
          system.add(ringSystem)
          const ringGeometry = trackGeo(new THREE.RingGeometry(1.45, 2.78, 128, 1))
          const ringMain = new THREE.Mesh(ringGeometry, ringMat)
          ringMain.rotation.x = Math.PI / 2
          ringMain.rotation.z = 0.16
          ringSystem.add(ringMain)
          const ringInner = new THREE.Mesh(ringGeometry, ringMat.clone())
          ringInner.material.opacity = 0.5
          trackMat(ringInner.material)
          ringInner.scale.setScalar(0.86)
          ringInner.rotation.x = Math.PI / 2
          ringInner.rotation.z = -0.22
          ringSystem.add(ringInner)
          addOrbitRing(ringSystem, 2.44, 0.012, G, [Math.PI / 2, 0, 0])

          const moons: { mesh: InstanceType<typeof THREE.Mesh>; orbit: InstanceType<typeof THREE.Group>; speed: number; phase: number }[] = []
          const moonDefs: [number, number, number, number, number][] = [
            [1.82, 0.32, 0.5, 0.085, G],
            [2.18, -0.22, 2.4, 0.06, A2],
            [2.62, 0.16, 4.3, 0.05, PALE_GOLD],
          ]
          for (const [radius, speed, phase, r, color] of moonDefs) {
            const orbit = new THREE.Group()
            orbit.rotation.set(0.24, 0, 0.12)
            const mesh = new THREE.Mesh(
              trackGeo(new THREE.SphereGeometry(r, 18, 14)),
              trackMat(new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, emissive: color, emissiveIntensity: 0.18 })),
            )
            mesh.position.x = radius
            orbit.add(mesh)
            const orbitPts = [] as InstanceType<typeof THREE.Vector3>[]
            for (let i = 0; i < 96; i += 1) {
              const a = (i / 96) * Math.PI * 2
              orbitPts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius))
            }
            const line = new THREE.LineLoop(
              trackGeo(new THREE.BufferGeometry().setFromPoints(orbitPts)),
              trackMat(new THREE.LineBasicMaterial({ color: A2, transparent: true, opacity: 0.2 })),
            )
            orbit.add(line)
            system.add(orbit)
            moons.push({ mesh, orbit, speed, phase })
          }

          const stars = addStars(world, compact ? 48 : 90, A, 0.03, 4.6, 1.1)
          addStars(world, compact ? 20 : 38, G, 0.04, 4.2, 0.9)

          update = (elapsed, _dt, px, py) => {
            world.position.y = Math.sin(elapsed * 0.5) * 0.04
            planet.rotation.y = elapsed * 0.16
            clouds.rotation.y = elapsed * 0.215
            clouds.rotation.x = Math.sin(elapsed * 0.07) * 0.025
            ringSystem.rotation.y = Math.sin(elapsed * 0.12) * 0.04
            ringSystem.rotation.z = 0.03 + Math.sin(elapsed * 0.16) * 0.025
            ringInner.rotation.y = -elapsed * 0.025
            moons.forEach((moon, i) => {
              const a = elapsed * moon.speed * 1.7 + moon.phase
              moon.mesh.position.set(Math.cos(a) * (1.82 + i * 0.4), 0, Math.sin(a) * (1.82 + i * 0.4))
              moon.mesh.rotation.y = elapsed * 0.3
            })
            system.rotation.y = Math.sin(elapsed * 0.16) * 0.12 + px * 0.16
            system.rotation.x = 0.18 + py * 0.045
            stars.rotation.y = elapsed * 0.014
            core.intensity = 22 + Math.sin(elapsed * 1.4) * 4
            warm.intensity = 19 + Math.sin(elapsed * 0.8 + 1) * 4
          }
        }

        // ─────────────────────────────────────────────────────────────
        // 04 · 创作：悬浮羽毛笔、展开的羊皮卷与墨水瓶
        // ─────────────────────────────────────────────────────────────
        if (variant === 'quill') {
          addGlow(0, -0.2, -1.0, 5.2, false, 0.5)
          addGlow(1.2, 0.7, -0.8, 2.6, true, 0.55)

          const paperTex = loadTexture('manuscript', [1.5, 1])
          const scroll = new THREE.Group()
          scroll.position.set(0, -0.72, 0)
          scroll.rotation.z = -0.05
          world.add(scroll)

          const scrollGeo = trackGeo(new THREE.PlaneGeometry(2.25, 1.38, 30, 10))
          const scrollPos = scrollGeo.attributes.position
          for (let i = 0; i < scrollPos.count; i += 1) {
            const x = scrollPos.getX(i)
            const t = x / 2.25 + 0.5
            scrollPos.setZ(i, Math.sin(Math.min(1, Math.max(0, t)) * Math.PI) * 0.09 + Math.sin(scrollPos.getY(i) * 3.2) * 0.02)
          }
          scrollGeo.computeVertexNormals()
          const sheet = new THREE.Mesh(scrollGeo, creamMat(paperTex))
          sheet.rotation.x = -Math.PI / 2
          scroll.add(sheet)

          const rollerMat = ornateGoldMat(loadTexture('gold-filigree', [2, 2]))
          for (const z of [-0.72, 0.72]) {
            const roller = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.07, 0.07, 2.44, 20)), rollerMat)
            roller.rotation.z = Math.PI / 2
            roller.position.set(0, 0.03, z)
            scroll.add(roller)
            for (const x of [-1.24, 1.24]) {
              const cap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.105, 18, 14)), rollerMat)
              cap.position.set(x, 0.03, z)
              scroll.add(cap)
            }
          }

          // ink bottle
          const ink = new THREE.Group()
          ink.position.set(-1.3, -0.36, 0.35)
          world.add(ink)
          const inkGlass = glassMat(A2, 0.4, A, 0.22)
          const inkBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.28, 0.36, 32)), inkGlass)
          ink.add(inkBody)
          const inkLiquid = new THREE.Mesh(
            trackGeo(new THREE.CylinderGeometry(0.2, 0.22, 0.16, 12)),
            trackMat(new THREE.MeshStandardMaterial({ color: INK, roughness: 0.18, metalness: 0.4 })),
          )
          inkLiquid.position.y = -0.06
          ink.add(inkLiquid)
          const neck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.12, 0.14, 0.12, 24)), inkGlass)
          neck.position.y = 0.23
          ink.add(neck)
          const inkRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.125, 0.022, 10, 32)), goldMat())
          inkRim.rotation.x = Math.PI / 2
          inkRim.position.y = 0.29
          ink.add(inkRim)

          // Feather quill built from real geometry: curved shaft + paired barbs
          const quill = new THREE.Group()
          const feather = new THREE.Group()
          quill.add(feather)
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(0.1, 0.48, 0.04),
            new THREE.Vector3(0.22, 0.96, 0.06),
            new THREE.Vector3(0.36, 1.45, 0.02),
          ])
          const shaftMat = creamMat()
          const shaft = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(curve, 32, 0.018, 6, false)), shaftMat)
          feather.add(shaft)
          const nib = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.06, 0.25, 12)), goldMat(G))
          nib.position.set(0, -0.13, 0)
          nib.rotation.z = Math.PI
          feather.add(nib)
          const nibTip = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.04, 14, 12)), goldMat(PALE_GOLD, 0.6))
          nibTip.position.set(0, -0.27, 0)
          feather.add(nibTip)

          const leafShape = new THREE.Shape()
          leafShape.moveTo(0, 0)
          leafShape.quadraticCurveTo(0.42, 0.52, 1, 0)
          leafShape.quadraticCurveTo(0.42, -0.52, 0, 0)
          const leafGeo = trackGeo(new THREE.ShapeGeometry(leafShape, 10))
          const leafMats = [
            trackMat(new THREE.MeshPhysicalMaterial({ color: 0xf6eddc, roughness: 0.55, metalness: 0.05, transparent: true, opacity: 0.96, side: THREE.DoubleSide, clearcoat: 0.5, emissive: 0x4d3b24, emissiveIntensity: 0.12 })),
            trackMat(new THREE.MeshPhysicalMaterial({ color: 0xf2dfbd, roughness: 0.5, metalness: 0.12, transparent: true, opacity: 0.93, side: THREE.DoubleSide, clearcoat: 0.5, emissive: 0x66481f, emissiveIntensity: 0.16 })),
          ]
          const featherParts: { mesh: InstanceType<typeof THREE.Mesh>; side: number; i: number }[] = []
          const steps = 22
          for (let i = 0; i < steps; i += 1) {
            const t = 0.12 + (i / (steps - 1)) * 0.82
            const point = curve.getPointAt(t)
            const tangent = curve.getTangentAt(t)
            const angle = Math.atan2(tangent.y, tangent.x)
            const len = 0.42 * (0.45 + Math.sin(Math.min(1, t) * Math.PI) * 0.9) * (1 - t * 0.38)
            for (const side of [-1, 1]) {
              const leaf = new THREE.Mesh(leafGeo, leafMats[(i + (side > 0 ? 1 : 0)) % 2])
              leaf.position.copy(point)
              leaf.rotation.z = angle + side * (0.66 - t * 0.22) - (side < 0 ? Math.PI : 0)
              leaf.scale.set(len, side * len * 0.56, 1)
              leaf.rotation.x = side * 0.1
              feather.add(leaf)
              featherParts.push({ mesh: leaf, side, i })
            }
          }
          // gold band at the base of the feather
          const featherCollar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.045, 0.055, 0.11, 16)), goldMat())
          featherCollar.position.set(0.01, 0.06, 0.01)
          feather.add(featherCollar)

          quill.position.set(0.38, 0.25, 0.5)
          quill.rotation.set(0.05, -0.2, -0.58)
          world.add(quill)

          const inkDrops: { mesh: InstanceType<typeof THREE.Mesh>; base: InstanceType<typeof THREE.Vector3>; phase: number }[] = []
          for (let i = 0; i < 4; i += 1) {
            const drop = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.035, 12, 12)), goldMat(G))
            drop.position.set(-0.8 + i * 0.38, -0.05 + (i % 2) * 0.35, 0.2 + (i % 3) * 0.15)
            world.add(drop)
            inkDrops.push({ mesh: drop, base: drop.position.clone(), phase: i * 1.4 })
          }

          const ring = addOrbitRing(world, 1.82, 0.02, G, [1.2, 0.16, 0.38])
          const stars = addStars(world, compact ? 34 : 62, G, 0.035, 4.0, 0.9)

          update = (elapsed, _dt, px, py) => {
            world.position.y = Math.sin(elapsed * 0.5) * 0.04
            scroll.rotation.y = Math.sin(elapsed * 0.22) * 0.1 + px * 0.14
            scroll.rotation.x = py * 0.05
            scroll.position.y = -0.72 + Math.sin(elapsed * 0.6) * 0.03
            quill.position.x = 0.38 + Math.sin(elapsed * 0.42) * 0.2
            quill.position.y = 0.25 + Math.sin(elapsed * 0.66) * 0.09
            quill.rotation.z = -0.58 + Math.sin(elapsed * 0.5) * 0.07
            quill.rotation.y = -0.2 + Math.sin(elapsed * 0.35) * 0.12 + px * 0.15
            nibTip.scale.setScalar(0.9 + Math.sin(elapsed * 2.4) * 0.16)
            feather.rotation.x = Math.sin(elapsed * 0.55) * 0.035
            featherParts.forEach((part) => {
              part.mesh.rotation.x = part.side * 0.1 + Math.sin(elapsed * 0.8 + part.i * 0.3) * 0.018
            })
            scroll.position.x = Math.sin(elapsed * 0.4) * 0.02
            ring.rotation.z = 0.38 + elapsed * 0.06
            inkDrops.forEach((drop) => {
              drop.mesh.position.y = drop.base.y + Math.sin(elapsed * 0.7 + drop.phase) * 0.06
              drop.mesh.rotation.x = elapsed * 0.3
            })
            stars.rotation.y = elapsed * 0.014
            core.intensity = 21 + Math.sin(elapsed * 1.35) * 4
          }
        }

        // ─────────────────────────────────────────────────────────────
        // 05 · 个人中心：金色星章 + 月桂环 + 玻璃底座
        // ─────────────────────────────────────────────────────────────
        if (variant === 'medal') {
          addGlow(0, 0.05, -1.1, 4.6, true, 0.55)
          addGlow(0, 0, -0.9, 3.2, false, 0.4)

          const medal = new THREE.Group()
          medal.position.y = -0.1
          world.add(medal)
          const leatherTex = loadTexture('leather')
          const goldOrnate = ornateGoldMat(loadTexture('gold-filigree', [2, 2]))
          const medalMarble = loadTexture('marble')

          // Ribbon
          const ribbonMat = trackMat(new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: leatherTex,
            bumpMap: compact ? undefined : leatherTex,
            bumpScale: compact ? 0 : 0.03,
            roughness: 0.52,
            metalness: 0.18,
            emissive: A2,
            emissiveIntensity: 0.16,
          }))
          for (const side of [-1, 1]) {
            const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.3, 1.1, 0.035)), ribbonMat)
            strip.position.set(side * 0.16, 1.05, -0.04)
            strip.rotation.z = side * 0.16
            medal.add(strip)
            const edge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.035, 1.08, 0.045)), goldMat())
            edge.position.set(side * 0.3, 1.05, -0.028)
            edge.rotation.z = side * 0.16
            medal.add(edge)
          }

          const gold = goldOrnate
          const disc = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.84, 0.84, 0.13, 56)), gold)
          disc.rotation.x = Math.PI / 2
          medal.add(disc)
          const rimRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.86, 0.055, 16, 72)), gold)
          medal.add(rimRing)
          const innerRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.74, 0.02, 10, 64)), goldMat(L, 0.45))
          innerRim.position.z = 0.08
          medal.add(innerRim)

          const enamel = new THREE.Mesh(
            trackGeo(new THREE.RingGeometry(0.59, 0.71, 64)),
            trackMat(new THREE.MeshStandardMaterial({
              color: 0xffffff,
              map: medalMarble,
              bumpMap: compact ? undefined : medalMarble,
              bumpScale: compact ? 0 : 0.018,
              roughness: 0.34,
              metalness: 0.32,
              emissive: A,
              emissiveIntensity: 0.26,
            })),
          )
          enamel.position.z = 0.075
          medal.add(enamel)

          // Embossed five-point star
          const starShape = new THREE.Shape()
          for (let i = 0; i < 10; i += 1) {
            const outer = i % 2 === 0
            const radius = outer ? 0.46 : 0.2
            const angle = (i / 10) * Math.PI * 2 + Math.PI / 2
            const x = Math.cos(angle) * radius
            const y = Math.sin(angle) * radius
            if (i === 0) starShape.moveTo(x, y)
            else starShape.lineTo(x, y)
          }
          starShape.closePath()
          const star = new THREE.Mesh(
            trackGeo(new THREE.ExtrudeGeometry(starShape, { depth: 0.07, bevelEnabled: true, bevelSegments: 2, bevelSize: 0.025, bevelThickness: 0.02, curveSegments: 8 })),
            goldOrnate,
          )
          star.position.z = 0.07
          medal.add(star)
          const starCore = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.08, 16, 16)), glassMat(L, 0.72, G, 0.85))
          starCore.position.z = 0.17
          medal.add(starCore)

          // Top loop + gem
          const loop = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.17, 0.04, 12, 36)), gold)
          loop.position.set(0, 0.99, 0)
          medal.add(loop)
          const topGem = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.105, 0)), glassMat(WARM_WHITE, 0.85, G, 0.7))
          topGem.position.set(0, 1.24, 0.02)
          medal.add(topGem)

          // Laurel wreath
          const wreath = new THREE.Group()
          medal.add(wreath)
          const leafShape = new THREE.Shape()
          leafShape.moveTo(0, 0)
          leafShape.quadraticCurveTo(0.5, 0.46, 1, 0)
          leafShape.quadraticCurveTo(0.5, -0.46, 0, 0)
          const laurelGeo = trackGeo(new THREE.ShapeGeometry(leafShape, 8))
          const laurelMat = goldMat(PALE_GOLD, 0.2)
          for (const side of [-1, 1]) {
            const arc = new THREE.EllipseCurve(0, 0, 1.02, 1.02, side > 0 ? -2.55 : Math.PI - 1.35, side > 0 ? -0.55 : Math.PI + 0.55, false, 0)
            const pts = arc.getPoints(40)
            const branch = new THREE.Mesh(
              trackGeo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p.x, p.y, 0))), 36, 0.022, 8, false)),
              laurelMat,
            )
            wreath.add(branch)
            pts.forEach((p, i) => {
              if (i % 3 !== 1) return
              const leaf = new THREE.Mesh(laurelGeo, laurelMat)
              leaf.position.set(p.x, p.y, 0.05)
              const tangentAngle = Math.atan2(p.y, p.x) + (side > 0 ? -Math.PI / 2 : Math.PI / 2)
              leaf.rotation.z = tangentAngle + side * 0.58
              leaf.scale.set(0.24, 0.13, 1)
              wreath.add(leaf)
            })
          }

          // Podium glow ring
          const ringA = addOrbitRing(world, 1.42, 0.025, G, [1.22, 0.16, 0.34])
          const ringB = addOrbitRing(world, 1.72, 0.012, A2, [1.4, -0.14, -0.26], glassMat(A2, 0.7, A2, 0.45))
          const sparkles: { mesh: InstanceType<typeof THREE.Mesh>; radius: number; speed: number; phase: number; y: number }[] = []
          for (let i = 0; i < 5; i += 1) {
            const s = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.055, 0)), glassMat(i % 2 ? WARM_WHITE : L, 0.9, i % 2 ? G : A, 0.8))
            world.add(s)
            sparkles.push({ mesh: s, radius: 1.3 + (i % 3) * 0.22, speed: 0.35 + (i % 2) * 0.16, phase: i * 1.2, y: -0.35 + (i % 3) * 0.45 })
          }
          const stars = addStars(world, compact ? 28 : 50, G, 0.032, 3.8, 0.9)

          update = (elapsed, _dt, px, py) => {
            world.position.y = Math.sin(elapsed * 0.55) * 0.04
            medal.rotation.y = Math.sin(elapsed * 0.35) * 0.5 + px * 0.2
            medal.rotation.x = 0.05 + Math.sin(elapsed * 0.3) * 0.04 + py * 0.04
            starCore.position.z = 0.17 + Math.sin(elapsed * 1.4) * 0.02
            starCore.scale.setScalar(0.94 + Math.sin(elapsed * 1.8) * 0.12)
            topGem.rotation.y = elapsed * 0.5
            topGem.position.y = 1.24 + Math.sin(elapsed * 1.1) * 0.025
            wreath.rotation.z = Math.sin(elapsed * 0.24) * 0.025
            ringA.rotation.z = 0.34 + elapsed * 0.07
            ringB.rotation.z = -0.26 - elapsed * 0.05
            sparkles.forEach((s) => {
              const a = elapsed * s.speed + s.phase
              s.mesh.position.set(Math.cos(a) * s.radius, s.y + Math.sin(a * 1.4) * 0.22, Math.sin(a) * s.radius * 0.48)
              s.mesh.rotation.set(elapsed * 0.4, elapsed * 0.5, 0)
            })
            stars.rotation.y = elapsed * 0.016
            core.intensity = 20 + Math.sin(elapsed * 1.3) * 4
            warm.intensity = 22 + Math.sin(elapsed * 0.9) * 4
          }
        }

        // ─────────────────────────────────────────────────────────────
        // 06 · 学术助手：玻璃知识球 + 内核晶体 + 轨道节点
        // ─────────────────────────────────────────────────────────────
        if (variant === 'orb') {
          addGlow(0, 0, -1.0, 5.0, false, 0.52)
          addGlow(1.0, 1.0, -0.8, 2.4, true, 0.45)

          const sphere = new THREE.Group()
          world.add(sphere)
          const shellGeo = trackGeo(new THREE.IcosahedronGeometry(1.06, 1))
          const shell = new THREE.Mesh(shellGeo, glassMat(A, 0.15, A2, 0.2))
          sphere.add(shell)
          const shellWire = addEdges(sphere, shellGeo, L, 0.45)
          shellWire.scale.setScalar(1.012)

          const coreGroup = new THREE.Group()
          sphere.add(coreGroup)
          const innerCrystal = new THREE.Mesh(trackGeo(new THREE.IcosahedronGeometry(0.42, 0)), glassMat(L, 0.45, A, 0.7))
          coreGroup.add(innerCrystal)
          const atlasCore = new THREE.Mesh(
            trackGeo(new THREE.SphereGeometry(0.34, 32, 24)),
            atlasMat(loadTexture('star-atlas'), 0.98, 0.85),
          )
          coreGroup.add(atlasCore)
          const innerWire = new THREE.LineSegments(
            trackGeo(new THREE.EdgesGeometry(trackGeo(new THREE.OctahedronGeometry(0.58, 0)))),
            trackMat(new THREE.LineBasicMaterial({ color: L, transparent: true, opacity: 0.62 })),
          )
          coreGroup.add(innerWire)
          const innerGlow = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.17, 16, 16)), trackMat(new THREE.MeshBasicMaterial({ color: L })))
          coreGroup.add(innerGlow)

          const axes: InstanceType<typeof THREE.Mesh>[] = []
          for (let i = 0; i < 3; i += 1) {
            const ring = addOrbitRing(sphere, 1.32 + i * 0.14, 0.02 - i * 0.004, i === 1 ? G : A2, [i * 0.9 + 0.4, i * 0.6, i * 0.4], i === 1 ? goldMat() : glassMat(A2, 0.7, A2, 0.5))
            axes.push(ring)
            const node = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.075, 0)), glassMat(i === 1 ? WARM_WHITE : L, 0.9, i === 1 ? G : A, 0.8))
            node.position.x = 1.32 + i * 0.14
            ring.add(node)
          }

          // Floating little cubes orbiting the shell
          const nodes: { mesh: InstanceType<typeof THREE.Mesh>; radius: number; speed: number; phase: number; y: number }[] = []
          for (let i = 0; i < 7; i += 1) {
            const n = new THREE.Mesh(
              trackGeo(new THREE.BoxGeometry(0.1, 0.1, 0.1)),
              glassMat(i % 3 === 0 ? WARM_WHITE : L, 0.64, i % 3 === 0 ? G : A2, 0.45),
            )
            world.add(n)
            nodes.push({ mesh: n, radius: 1.38 + (i % 3) * 0.26, speed: 0.22 + (i % 3) * 0.1, phase: i * 1.05, y: -0.6 + (i % 4) * 0.38 })
          }

          // orbiting knowledge points
          const stars = addStars(world, compact ? 42 : 78, A, 0.032, 4.4, 1.1)
          addStars(world, compact ? 18 : 32, G, 0.04, 4.0, 0.9)

          update = (elapsed, _dt, px, py) => {
            world.position.y = Math.sin(elapsed * 0.5) * 0.04
            sphere.rotation.y = Math.sin(elapsed * 0.2) * 0.18 + px * 0.18
            sphere.rotation.x = Math.sin(elapsed * 0.16) * 0.06 + py * 0.05
            shell.rotation.y = elapsed * 0.035
            shellWire.rotation.y = shell.rotation.y
            coreGroup.rotation.y = -elapsed * 0.28
            coreGroup.rotation.x = Math.sin(elapsed * 0.25) * 0.35
            innerCrystal.scale.setScalar(0.95 + Math.sin(elapsed * 1.7) * 0.08)
            innerGlow.scale.setScalar(0.92 + Math.sin(elapsed * 2.1) * 0.14)
            axes[0].rotation.z = elapsed * 0.14
            axes[1].rotation.z = -elapsed * 0.1
            axes[2].rotation.z = elapsed * 0.07
            nodes.forEach((n) => {
              const a = elapsed * n.speed + n.phase
              n.mesh.position.set(Math.cos(a) * n.radius, n.y + Math.sin(a * 1.2) * 0.24, Math.sin(a) * n.radius * 0.5)
              n.mesh.rotation.set(elapsed * 0.35, elapsed * 0.45, 0)
            })
            stars.rotation.y = elapsed * 0.016
            core.intensity = 24 + Math.sin(elapsed * 1.6) * 5
            warm.intensity = 18 + Math.sin(elapsed * 0.9) * 3
          }
        }

        // Pointer parallax + click inertia. The spring integration gives the
        // model real momentum instead of a fixed ease toward the cursor.
        const pointer = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 }
        const spin = { x: 0, y: 0, vx: 0, vy: 0 }
        const onPointerMove = (event: PointerEvent) => {
          if (event.pointerType !== 'mouse') return
          pointer.tx = (event.clientX / window.innerWidth - 0.5) * 2
          pointer.ty = (event.clientY / window.innerHeight - 0.5) * 2
        }
        const onPointerLeave = () => {
          pointer.tx = 0
          pointer.ty = 0
        }
        const onPointerDown = (event: PointerEvent) => {
          const rect = host.getBoundingClientRect()
          const pad = 20
          if (
            event.clientX < rect.left - pad || event.clientX > rect.right + pad ||
            event.clientY < rect.top - pad || event.clientY > rect.bottom + pad
          ) return
          spin.vx += ((event.clientX - (rect.left + rect.width / 2)) / Math.max(rect.width, 1)) * 7
          spin.vy += ((event.clientY - (rect.top + rect.height / 2)) / Math.max(rect.height, 1)) * 5
        }
        if (!reducedMotion && finePointer) {
          window.addEventListener('pointermove', onPointerMove, { passive: true })
          window.addEventListener('pointerleave', onPointerLeave)
        }
        if (!reducedMotion) window.addEventListener('pointerdown', onPointerDown, { passive: true })

        const gl = renderer.getContext()
        const glInfo = gl.getExtension('WEBGL_debug_renderer_info')
        const rendererName = glInfo ? String(gl.getParameter(glInfo.UNMASKED_RENDERER_WEBGL)) : ''
        const softwareGL = /swiftshader|llvmpipe|softpipe|software/i.test(rendererName)
        let quality = softwareGL ? 0.58 : 1
        let frameBudgetMs = 0
        const resize = () => {
          const { w, h } = size()
          const baseDpr = Math.min(window.devicePixelRatio || 1, compact ? 1.25 : 1.5)
          renderer.setPixelRatio(baseDpr * quality)
          renderer.setSize(w, h, false)
          camera.aspect = w / h
          camera.updateProjectionMatrix()
          host.dataset.quality = quality.toFixed(2)
        }
        resize()
        const resizeObserver = new ResizeObserver(() => {
          resize()
          if (reducedMotion) {
            update(0, 0, 0, 0)
            renderer.render(scene, camera)
          }
        })
        resizeObserver.observe(host)

        let visible = true
        const intersectionObserver = new IntersectionObserver((entries) => {
          visible = entries.some((entry) => entry.isIntersecting)
        }, { threshold: 0.02 })
        intersectionObserver.observe(host)

        let raf = 0
        let last = performance.now()
        let elapsed = 0
        let announced = false
        let perfTime = 0
        let perfFrames = 0
        const renderFrame = (now: number) => {
          const rawDt = (now - last) / 1000
          const dt = Math.min(0.05, Math.max(0, rawDt))
          last = now
          elapsed += dt
          if (rawDt > 0 && rawDt < 0.6) {
            perfTime += rawDt
            perfFrames += 1
            if (perfTime >= 0.5 || perfFrames >= 30) {
              const avg = perfTime / perfFrames
              if (avg > 0.034 && quality > 0.42) {
                quality = Math.max(0.42, quality * (avg > 0.09 ? 0.7 : 0.82))
                resize()
              } else if (avg > 0.05) {
                frameBudgetMs = 34
              }
              perfTime = 0
              perfFrames = 0
            }
          }
          pointer.vx += ((pointer.tx - pointer.x) * 11 - pointer.vx * 5.4) * dt
          pointer.vy += ((pointer.ty - pointer.y) * 11 - pointer.vy * 5.4) * dt
          pointer.x += pointer.vx * dt
          pointer.y += pointer.vy * dt
          spin.vx += (-spin.x * 8.5 - spin.vx * 3.2) * dt
          spin.vy += (-spin.y * 8.5 - spin.vy * 3.2) * dt
          spin.x += spin.vx * dt
          spin.y += spin.vy * dt
          world.rotation.y = spin.x
          world.rotation.x = spin.y
          update(elapsed, dt, pointer.x, pointer.y)
          renderer.render(scene, camera)
          if (!announced) {
            announced = true
            host.dataset.ready = 'true'
          }
        }

        if (reducedMotion) {
          renderFrame(performance.now())
        } else {
          let lastRender = 0
          const loop = (now: number) => {
            raf = requestAnimationFrame(loop)
            if (!visible || document.hidden) {
              last = now
              return
            }
            const budget = Math.max(softwareGL ? 90 : 0, frameBudgetMs)
            if (budget && now - lastRender < budget) return
            lastRender = now
            renderFrame(now)
          }
          raf = requestAnimationFrame(loop)
        }

        const onContextLost = (event: Event) => {
          event.preventDefault()
          cancelAnimationFrame(raf)
          host.dataset.ready = 'lost'
          host.classList.add('is-webgl-lost')
        }
        renderer.domElement.addEventListener('webglcontextlost', onContextLost)

        dispose = () => {
          cancelAnimationFrame(raf)
          resizeObserver.disconnect()
          intersectionObserver.disconnect()
          window.removeEventListener('pointermove', onPointerMove)
          window.removeEventListener('pointerleave', onPointerLeave)
          window.removeEventListener('pointerdown', onPointerDown)
          renderer.domElement.removeEventListener('webglcontextlost', onContextLost)
          for (const geo of geometries) geo.dispose()
          for (const mat of materials) mat.dispose()
          for (const tex of textures) tex.dispose()
          renderer.dispose()
          renderer.domElement.remove()
        }
      } catch (error) {
        console.warn('3D scene model unavailable', variant, error)
      }
    })()

    return () => {
      cancelled = true
      dispose()
    }
  }, [variant, palette, resolvedTheme])

  return (
    <div
      ref={hostRef}
      className={`scene-model-host scene-model-host--${variant}`}
      data-variant={variant}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
      role={label ? 'img' : undefined}
    />
  )
}
