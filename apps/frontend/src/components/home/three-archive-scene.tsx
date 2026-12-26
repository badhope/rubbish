import { useEffect, useRef } from 'react'

/**
 * WebGL archive cluster for the homepage hero.
 *
 * Loaded lazily from `home-immersive.tsx` so three.js stays out of the initial
 * bundle. A CSS crystal behind the canvas keeps the composition intact while
 * this chunk downloads or when WebGL is unavailable.
 */
export default function ThreeArchiveScene({ onReady }: { onReady?: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let cancelled = false
    let dispose = () => {}

    void (async () => {
      try {
        const THREE = await import('three')
        if (cancelled || !host) return

        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        const width = () => Math.max(1, host.clientWidth)
        const height = () => Math.max(1, host.clientHeight)

        let renderer: InstanceType<typeof THREE.WebGLRenderer>
        try {
          const compact = window.innerWidth < 760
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
        renderer.toneMappingExposure = 1.06
        renderer.domElement.setAttribute('aria-hidden', 'true')
        renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;'
        host.appendChild(renderer.domElement)

        const scene = new THREE.Scene()
        const camera = new THREE.PerspectiveCamera(34, width() / height(), 0.1, 60)
        camera.position.set(0, 0.95, 9.3)
        camera.lookAt(0, 0.1, 0)

        const geometries: InstanceType<typeof THREE.BufferGeometry>[] = []
        const materials: InstanceType<typeof THREE.Material>[] = []
        const textures: InstanceType<typeof THREE.Texture>[] = []
        const track = <T extends InstanceType<typeof THREE.BufferGeometry>>(geo: T) => {
          geometries.push(geo)
          return geo
        }
        const trackMat = <T extends InstanceType<typeof THREE.Material>>(mat: T) => {
          materials.push(mat)
          return mat
        }
        const trackTex = <T extends InstanceType<typeof THREE.Texture>>(tex: T) => {
          textures.push(tex)
          return tex
        }

        const radialTexture = (stops: [number, string][]) => {
          const canvas = document.createElement('canvas')
          canvas.width = 256
          canvas.height = 256
          const ctx = canvas.getContext('2d')
          if (ctx) {
            const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
            for (const [offset, color] of stops) gradient.addColorStop(offset, color)
            ctx.fillStyle = gradient
            ctx.fillRect(0, 0, 256, 256)
          }
          const texture = trackTex(new THREE.CanvasTexture(canvas))
          texture.colorSpace = THREE.SRGBColorSpace
          return texture
        }

        const archiveTexture = (() => {
          const canvas = document.createElement('canvas')
          canvas.width = 384
          canvas.height = 384
          const ctx = canvas.getContext('2d')
          if (ctx) {
            ctx.clearRect(0, 0, 384, 384)
            ctx.fillStyle = 'rgba(194, 245, 221, 0.13)'
            ctx.fillRect(18, 18, 348, 348)
            ctx.strokeStyle = 'rgba(216, 255, 239, 0.38)'
            ctx.lineWidth = 2
            ctx.strokeRect(18, 18, 348, 348)
            ctx.strokeStyle = 'rgba(218, 247, 233, 0.34)'
            ctx.lineWidth = 1
            for (let x = 54; x < 350; x += 38) {
              ctx.beginPath()
              ctx.moveTo(x, 44)
              ctx.lineTo(x, 338)
              ctx.stroke()
            }
            for (let y = 76; y < 340; y += 34) {
              ctx.beginPath()
              ctx.moveTo(40, y)
              ctx.lineTo(344, y)
              ctx.stroke()
            }
            ctx.fillStyle = 'rgba(229, 204, 148, 0.34)'
            ctx.fillRect(42, 42, 96, 18)
            ctx.fillRect(42, 292, 168, 12)
            ctx.fillStyle = 'rgba(190, 242, 216, 0.22)'
            for (let i = 0; i < 8; i += 1) {
              ctx.fillRect(58 + i * 38, 218 + (i % 3) * 16, 18, 54 - (i % 3) * 12)
            }
          }
          const texture = trackTex(new THREE.CanvasTexture(canvas))
          texture.colorSpace = THREE.SRGBColorSpace
          return texture
        })()

        const glowTexture = radialTexture([
          [0, 'rgba(224, 255, 241, 0.95)'],
          [0.26, 'rgba(123, 235, 189, 0.48)'],
          [0.62, 'rgba(38, 143, 106, 0.14)'],
          [1, 'rgba(8, 38, 29, 0)'],
        ])
        const goldGlowTexture = radialTexture([
          [0, 'rgba(255, 231, 183, 0.8)'],
          [0.35, 'rgba(214, 170, 96, 0.26)'],
          [1, 'rgba(18, 46, 35, 0)'],
        ])
        const floorGlowTexture = radialTexture([
          [0, 'rgba(106, 224, 177, 0.52)'],
          [0.38, 'rgba(47, 147, 112, 0.22)'],
          [0.8, 'rgba(12, 58, 44, 0.06)'],
          [1, 'rgba(0, 0, 0, 0)'],
        ])

        const addGlow = (texture: InstanceType<typeof THREE.Texture>, color: number, scale: number, x: number, y: number, z: number) => {
          const mat = trackMat(new THREE.SpriteMaterial({
            map: texture,
            color,
            transparent: true,
            opacity: 0.58,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }))
          const sprite = new THREE.Sprite(mat)
          sprite.position.set(x, y, z)
          sprite.scale.setScalar(scale)
          scene.add(sprite)
          return sprite
        }
        addGlow(glowTexture, 0xd9ffef, 5.2, 0.1, 0.25, -0.7)
        addGlow(goldGlowTexture, 0xffe8bc, 3.4, 2.1, 1.6, -1.4)

        // ── Lighting ──────────────────────────────────────────────────
        scene.add(new THREE.AmbientLight(0x9de7cd, 0.92))
        const keyLight = new THREE.DirectionalLight(0xe9fff6, 1.85)
        keyLight.position.set(-2.5, 5.8, 4.2)
        scene.add(keyLight)
        const warmLight = new THREE.PointLight(0xffd89d, 24, 12, 1.7)
        warmLight.position.set(2.6, 2.4, 2.2)
        scene.add(warmLight)
        const coreLight = new THREE.PointLight(0x9bffdb, 39, 10, 1.8)
        coreLight.position.set(0, 0.7, 1.1)
        scene.add(coreLight)
        const rimLight = new THREE.PointLight(0x72d6ff, 17, 12, 1.8)
        rimLight.position.set(-2.7, 1.2, -2.8)
        scene.add(rimLight)

        // ── Reflective floor + pedestal ───────────────────────────────
        const floor = new THREE.Mesh(
          track(new THREE.PlaneGeometry(10.5, 10.5)),
          trackMat(new THREE.MeshBasicMaterial({
            map: floorGlowTexture,
            transparent: true,
            opacity: 0.6,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })),
        )
        floor.rotation.x = -Math.PI / 2
        floor.position.y = -1.55
        scene.add(floor)

        const metalMat = trackMat(new THREE.MeshStandardMaterial({
          color: 0x1f473a,
          metalness: 0.88,
          roughness: 0.28,
        }))
        const goldMat = trackMat(new THREE.MeshStandardMaterial({
          color: 0xc99d59,
          metalness: 0.95,
          roughness: 0.24,
          emissive: 0x36240c,
          emissiveIntensity: 0.35,
        }))
        const base = new THREE.Mesh(track(new THREE.CylinderGeometry(2.45, 2.7, 0.22, 64)), metalMat)
        base.position.y = -1.46
        scene.add(base)
        const step = new THREE.Mesh(track(new THREE.CylinderGeometry(2.04, 2.22, 0.2, 64)), metalMat)
        step.position.y = -1.27
        scene.add(step)
        const platform = new THREE.Mesh(
          track(new THREE.CylinderGeometry(1.78, 1.88, 0.13, 64)),
          trackMat(new THREE.MeshPhysicalMaterial({
            color: 0x2f806a,
            metalness: 0.22,
            roughness: 0.1,
            transparent: true,
            opacity: 0.55,
            clearcoat: 1,
            clearcoatRoughness: 0.08,
            emissive: 0x0e3f33,
            emissiveIntensity: 0.16,
          })),
        )
        platform.position.y = -1.11
        scene.add(platform)

        const rimOuter = new THREE.Mesh(track(new THREE.TorusGeometry(2.38, 0.05, 12, 120)), goldMat)
        rimOuter.rotation.x = Math.PI / 2
        rimOuter.position.y = -1.33
        scene.add(rimOuter)
        const rimInner = new THREE.Mesh(track(new THREE.TorusGeometry(1.82, 0.03, 12, 120)), goldMat)
        rimInner.rotation.x = Math.PI / 2
        rimInner.position.y = -1.04
        scene.add(rimInner)
        const floorRing = new THREE.Mesh(
          track(new THREE.TorusGeometry(3.05, 0.016, 8, 140)),
          trackMat(new THREE.MeshBasicMaterial({ color: 0x8deac6, transparent: true, opacity: 0.24 })),
        )
        floorRing.rotation.x = Math.PI / 2
        floorRing.position.y = -1.53
        scene.add(floorRing)

        // ── Archive cube cluster ──────────────────────────────────────
        const cluster = new THREE.Group()
        cluster.position.y = -0.85
        scene.add(cluster)

        const edgeMint = trackMat(new THREE.LineBasicMaterial({
          color: 0xe4fff4,
          transparent: true,
          opacity: 0.95,
        }))
        const edgeGold = trackMat(new THREE.LineBasicMaterial({
          color: 0xffe2a5,
          transparent: true,
          opacity: 0.6,
        }))
        const glassMint = trackMat(new THREE.MeshPhysicalMaterial({
          color: 0x62bda0,
          metalness: 0.22,
          roughness: 0.07,
          clearcoat: 1,
          clearcoatRoughness: 0.05,
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
          depthWrite: false,
        }))
        const glassBlue = trackMat(new THREE.MeshPhysicalMaterial({
          color: 0x6eb7c5,
          metalness: 0.26,
          roughness: 0.08,
          clearcoat: 1,
          transparent: true,
          opacity: 0.25,
          side: THREE.DoubleSide,
          depthWrite: false,
        }))
        const sheetMat = trackMat(new THREE.MeshBasicMaterial({
          map: archiveTexture,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false,
        }))

        const cubes: {
          group: InstanceType<typeof THREE.Group>
          baseY: number
          baseRotY: number
          baseRotX: number
          phase: number
          speed: number
          float: number
        }[] = []

        const addGlassCube = (
          size: number,
          x: number,
          y: number,
          z: number,
          rotY: number,
          rotX: number,
          tone: 'mint' | 'blue' = 'mint',
          sheets = true,
        ) => {
          const group = new THREE.Group()
          group.position.set(x, y, z)
          const geo = track(new THREE.BoxGeometry(size, size, size))
          const mesh = new THREE.Mesh(geo, tone === 'mint' ? glassMint : glassBlue)
          mesh.renderOrder = 1
          group.add(mesh)

          const outerEdges = new THREE.LineSegments(
            track(new THREE.EdgesGeometry(geo)),
            tone === 'mint' ? edgeMint : edgeGold,
          )
          outerEdges.renderOrder = 3
          group.add(outerEdges)

          const innerGeo = track(new THREE.BoxGeometry(size * 0.82, size * 0.82, size * 0.82))
          const innerEdges = new THREE.LineSegments(
            track(new THREE.EdgesGeometry(innerGeo)),
            trackMat(new THREE.LineBasicMaterial({
              color: tone === 'mint' ? 0xffe2a8 : 0xd5fff0,
              transparent: true,
              opacity: 0.28,
            })),
          )
          group.add(innerEdges)

          if (sheets) {
            for (let i = 0; i < 2; i += 1) {
              const sheet = new THREE.Mesh(track(new THREE.PlaneGeometry(size * 0.6, size * 0.6)), sheetMat)
              sheet.rotation.y = i === 0 ? 0.48 : -0.42
              sheet.rotation.x = -0.16
              sheet.position.set(i === 0 ? -size * 0.04 : size * 0.04, 0, i === 0 ? 0.02 : -0.02)
              sheet.renderOrder = 2
              group.add(sheet)
            }
          }

          const core = new THREE.Mesh(
            track(new THREE.OctahedronGeometry(size * 0.2, 0)),
            trackMat(new THREE.MeshBasicMaterial({
              color: 0xbfffe6,
              transparent: true,
              opacity: 0.42,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            })),
          )
          core.position.set(0, 0, 0)
          core.renderOrder = 2
          group.add(core)

          cluster.add(group)
          cubes.push({
            group,
            baseY: y,
            baseRotY: rotY,
            baseRotX: rotX,
            phase: cubes.length * 1.37,
            speed: 0.05 + (cubes.length % 3) * 0.018,
            float: 0.07 + (cubes.length % 2) * 0.025,
          })
          return group
        }

        addGlassCube(1.5, -1.02, 0.86, 0.18, 0.34, 0.08, 'mint')
        addGlassCube(1.32, 1.02, 1.18, -0.22, -0.38, -0.06, 'blue')
        addGlassCube(1.16, -0.72, 2.08, -0.34, 0.2, 0.12, 'blue')
        addGlassCube(1.08, 0.7, 2.16, 0.02, -0.26, -0.08, 'mint')
        addGlassCube(1.0, -0.52, 0.18, 0.62, 0.55, 0.15, 'blue')
        addGlassCube(0.96, 0.62, 0.28, 0.52, -0.48, -0.12, 'mint')

        // Bright central crystal
        const crystalMat = trackMat(new THREE.MeshPhysicalMaterial({
          color: 0xc9fff0,
          metalness: 0.1,
          roughness: 0.04,
          clearcoat: 1,
          transparent: true,
          opacity: 0.64,
          emissive: 0x62e8b9,
          emissiveIntensity: 0.8,
        }))
        const crystal = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.68, 0)), crystalMat)
        crystal.position.set(0.02, 1.05, 0.86)
        crystal.renderOrder = 4
        cluster.add(crystal)
        const crystalWire = new THREE.LineSegments(
          track(new THREE.EdgesGeometry(track(new THREE.OctahedronGeometry(0.7, 0)))),
          trackMat(new THREE.LineBasicMaterial({ color: 0xf4fff8, transparent: true, opacity: 0.88 })),
        )
        crystalWire.position.copy(crystal.position)
        cluster.add(crystalWire)
        const crystalCore = new THREE.Mesh(
          track(new THREE.OctahedronGeometry(0.24, 0)),
          trackMat(new THREE.MeshBasicMaterial({ color: 0xf4fff8 })),
        )
        crystalCore.position.copy(crystal.position)
        cluster.add(crystalCore)

        // ── Orbital rings ─────────────────────────────────────────────
        const rings = new THREE.Group()
        rings.position.set(0, -0.1, 0)
        scene.add(rings)
        const ringMatGold = trackMat(new THREE.MeshStandardMaterial({
          color: 0xe2bd7a,
          metalness: 0.97,
          roughness: 0.18,
          emissive: 0x553b14,
          emissiveIntensity: 0.6,
        }))
        const ringMatBlue = trackMat(new THREE.MeshStandardMaterial({
          color: 0x9ae7d6,
          metalness: 0.6,
          roughness: 0.2,
          emissive: 0x255d51,
          emissiveIntensity: 0.55,
        }))
        const ringA = new THREE.Mesh(track(new THREE.TorusGeometry(2.72, 0.058, 16, 160)), ringMatGold)
        ringA.rotation.set(1.12, 0.15, 0.36)
        rings.add(ringA)
        const ringB = new THREE.Mesh(track(new THREE.TorusGeometry(3.02, 0.036, 12, 160)), ringMatGold)
        ringB.rotation.set(1.42, -0.15, -0.32)
        rings.add(ringB)
        const ringC = new THREE.Mesh(track(new THREE.TorusGeometry(2.48, 0.016, 8, 140)), ringMatBlue)
        ringC.rotation.set(0.92, 0.35, 0.96)
        rings.add(ringC)

        for (const [r, theta, color, size] of [
          [2.72, 0.8, 0xffe5ac, 0.07],
          [2.72, 3.9, 0xffe5ac, 0.05],
          [3.02, 2.2, 0xd9fff0, 0.055],
          [2.48, 5.3, 0xb9ffe6, 0.045],
        ] as const) {
          const dot = new THREE.Mesh(
            track(new THREE.SphereGeometry(size, 16, 16)),
            trackMat(new THREE.MeshBasicMaterial({ color })),
          )
          dot.position.set(Math.cos(theta) * r, Math.sin(theta) * r, 0)
          // match the tilt of ringA/B/C approximately by attaching to a tilted group
          const dotHost = new THREE.Group()
          dotHost.rotation.copy(r === 3.02 ? ringB.rotation : r === 2.48 ? ringC.rotation : ringA.rotation)
          dotHost.add(dot)
          rings.add(dotHost)
        }

        // ── Floating shards ───────────────────────────────────────────
        const shards: {
          mesh: InstanceType<typeof THREE.Mesh>
          base: InstanceType<typeof THREE.Vector3>
          phase: number
          baseRot: InstanceType<typeof THREE.Euler>
        }[] = []
        const shardMat = trackMat(new THREE.MeshPhysicalMaterial({
          color: 0xb9f5dd,
          metalness: 0.16,
          roughness: 0.05,
          transparent: true,
          opacity: 0.44,
          clearcoat: 1,
          emissive: 0x2a7c63,
          emissiveIntensity: 0.45,
        }))
        const shardGeo = track(new THREE.OctahedronGeometry(1, 0))
        const shardData: [number, number, number, number, number][] = [
          [-2.35, 1.85, 0.5, 0.15, 0.8],
          [2.45, 2.05, 0.1, 0.12, 2.1],
          [-2.1, -0.5, 1.0, 0.11, 3.4],
          [2.25, -0.55, 0.75, 0.13, 4.6],
          [0.25, 2.95, -0.3, 0.14, 5.4],
          [-0.3, -0.65, 1.45, 0.09, 1.6],
          [1.65, 2.85, -0.6, 0.1, 0.2],
        ]
        shardData.forEach(([x, y, z, scale, phase]) => {
          const mesh = new THREE.Mesh(shardGeo, shardMat)
          mesh.position.set(x, y, z)
          mesh.scale.setScalar(scale)
          const baseRot = new THREE.Euler(phase * 0.7, phase, phase * 0.4)
          mesh.rotation.copy(baseRot)
          scene.add(mesh)
          shards.push({ mesh, base: new THREE.Vector3(x, y, z), phase, baseRot })
        })

        // ── Particle field ────────────────────────────────────────────
        const makeParticles = (count: number, color: number, size: number, radius: number) => {
          const positions = new Float32Array(count * 3)
          for (let i = 0; i < count; i += 1) {
            const angle = (i / count) * Math.PI * 2 * 7.3 + i * 0.71
            const r = radius * (0.55 + ((i * 37) % 100) / 100 * 0.7)
            const y = Math.sin(i * 2.17) * radius * 0.42 + 0.4
            positions[i * 3] = Math.cos(angle) * r
            positions[i * 3 + 1] = y
            positions[i * 3 + 2] = Math.sin(angle) * r * 0.7 - 0.5
          }
          const geo = track(new THREE.BufferGeometry())
          geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
          const mat = trackMat(new THREE.PointsMaterial({
            color,
            size,
            transparent: true,
            opacity: 0.78,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            sizeAttenuation: true,
          }))
          const points = new THREE.Points(geo, mat)
          scene.add(points)
          return points
        }
        const compactScene = window.innerWidth < 760
        const mintParticles = makeParticles(compactScene ? 76 : 132, 0xc8ffe8, 0.042, 4.8)
        const goldParticles = makeParticles(compactScene ? 28 : 46, 0xffe1a4, 0.05, 4.2)

        // ── Overhead light cone ───────────────────────────────────────
        const beamMat = trackMat(new THREE.MeshBasicMaterial({
          color: 0xa9f5d9,
          transparent: true,
          opacity: 0.024,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }))
        const beam = new THREE.Mesh(track(new THREE.CylinderGeometry(0.25, 2.7, 6.2, 36, 1, true)), beamMat)
        beam.position.set(0, 2.5, -0.5)
        scene.add(beam)

        // ── Interaction + resize ──────────────────────────────────────
        const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
        const onPointerMove = (event: PointerEvent) => {
          if (event.pointerType !== 'mouse') return
          pointer.tx = (event.clientX / window.innerWidth - 0.5) * 2
          pointer.ty = (event.clientY / window.innerHeight - 0.5) * 2
        }
        const onPointerLeave = () => {
          pointer.tx = 0
          pointer.ty = 0
        }
        if (!reducedMotion) {
          window.addEventListener('pointermove', onPointerMove, { passive: true })
          window.addEventListener('pointerleave', onPointerLeave)
        }

        const resize = () => {
          const w = width()
          const h = height()
          const dpr = Math.min(window.devicePixelRatio || 1, w < 700 ? 1.25 : 1.55)
          renderer.setPixelRatio(dpr)
          renderer.setSize(w, h, false)
          camera.aspect = w / h
          camera.updateProjectionMatrix()
        }
        resize()
        const resizeObserver = new ResizeObserver(() => {
          resize()
          if (reducedMotion) renderer.render(scene, camera)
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
        const renderFrame = (now: number) => {
          const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
          last = now
          elapsed += dt

          pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 3.2)
          pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 3.2)
          camera.position.x = pointer.x * 0.34
          camera.position.y = 0.95 - pointer.y * 0.22
          camera.lookAt(0, 0.1, 0)

          cluster.rotation.y = Math.sin(elapsed * 0.16) * 0.12 + pointer.x * 0.18
          cluster.rotation.x = pointer.y * 0.06
          rings.rotation.y = elapsed * 0.075 + pointer.x * 0.12
          rings.rotation.z = Math.sin(elapsed * 0.12) * 0.06
          crystal.rotation.y = elapsed * 0.35
          crystal.rotation.x = Math.sin(elapsed * 0.25) * 0.18
          crystalWire.rotation.y = elapsed * 0.35
          crystalWire.rotation.x = Math.sin(elapsed * 0.25) * 0.18
          crystalCore.scale.setScalar(0.92 + Math.sin(elapsed * 1.8) * 0.1)
          crystal.position.y = 1.05 + Math.sin(elapsed * 0.8) * 0.05
          crystalWire.position.y = crystal.position.y
          crystalCore.position.y = crystal.position.y
          coreLight.intensity = 34 + Math.sin(elapsed * 1.7) * 6
          warmLight.intensity = 21 + Math.sin(elapsed * 0.9 + 1) * 4

          for (const cube of cubes) {
            cube.group.position.y = cube.baseY + Math.sin(elapsed * 0.55 + cube.phase) * cube.float
            cube.group.rotation.y = cube.baseRotY + elapsed * cube.speed
            cube.group.rotation.x = cube.baseRotX + Math.sin(elapsed * 0.32 + cube.phase) * 0.04
          }
          for (const shard of shards) {
            shard.mesh.position.y = shard.base.y + Math.sin(elapsed * 0.48 + shard.phase) * 0.16
            shard.mesh.rotation.y = shard.baseRot.y + elapsed * 0.16
            shard.mesh.rotation.x = shard.baseRot.x + Math.sin(elapsed * 0.4 + shard.phase) * 0.12
          }
          mintParticles.rotation.y = elapsed * 0.018
          goldParticles.rotation.y = -elapsed * 0.014

          renderer.render(scene, camera)
          if (!announced) {
            announced = true
            host.dataset.ready = 'true'
            onReady?.()
          }
        }

        if (reducedMotion) {
          renderFrame(performance.now())
        } else {
          const loop = (now: number) => {
            raf = requestAnimationFrame(loop)
            if (!visible || document.hidden) {
              last = now
              return
            }
            renderFrame(now)
          }
          raf = requestAnimationFrame(loop)
        }

        dispose = () => {
          cancelAnimationFrame(raf)
          resizeObserver.disconnect()
          intersectionObserver.disconnect()
          window.removeEventListener('pointermove', onPointerMove)
          window.removeEventListener('pointerleave', onPointerLeave)
          for (const geo of geometries) geo.dispose()
          for (const mat of materials) mat.dispose()
          for (const tex of textures) tex.dispose()
          renderer.dispose()
          renderer.domElement.remove()
        }
      } catch (error) {
        // The CSS archive fallback stays visible if WebGL or three.js fails.
        console.warn('3D archive scene unavailable', error)
      }
    })()

    return () => {
      cancelled = true
      dispose()
    }
  }, [onReady])

  return <div ref={hostRef} className="three-archive-host" aria-hidden="true" />
}