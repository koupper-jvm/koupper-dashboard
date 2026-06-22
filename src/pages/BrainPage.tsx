import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'

interface GraphNode {
  id: string
  label: string
  filePath: string
  collection: string
  type: string
  chunks: number
  color: string
}

interface GraphEdge {
  source: string
  target: string
  weight?: number
}

interface GraphData {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

function useGraphData() {
  const [data, setData] = useState<GraphData>({ nodes: [], edges: [] })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    async function fetchGraph() {
      try {
        const res = await fetch('/api/knowledge/graph')
        const json = await res.json()
        if (alive && !json.error) setData(json as GraphData)
      } catch { /* endpoint may not be available yet */ }
      finally { if (alive) setLoading(false) }
    }
    fetchGraph()
    const interval = setInterval(fetchGraph, 15000)
    return () => { alive = false; clearInterval(interval) }
  }, [])

  return { data, loading }
}

const TYPE_COLORS: Record<string, number> = {
  pdf: 0xef4444, txt: 0x22c55e, md: 0x3b82f6,
  csv: 0xf59e0b, json: 0x8b5cf6, html: 0x06b6d4,
  yaml: 0xec4899,
}

function typeColor(ext: string): number {
  return TYPE_COLORS[ext] ?? 0x94a3b8
}

export default function BrainGraph() {
  const containerRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const labelRendererRef = useRef<CSS2DRenderer | null>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const spheresRef = useRef<THREE.Group>(new THREE.Group())
  const animRef = useRef<number>(0)
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null)
  const { data, loading } = useGraphData()

  // Init Three.js scene
  useEffect(() => {
    if (!containerRef.current) return
    const container = containerRef.current
    const w = container.clientWidth
    const h = container.clientHeight
    if (w === 0 || h === 0) return

    // Scene
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x0a0a1a)
    sceneRef.current = scene

    // Camera
    const camera = new THREE.PerspectiveCamera(45, w / h, 1, 2000)
    camera.position.set(120, 60, 200)
    camera.lookAt(0, 0, 0)
    cameraRef.current = camera

    // WebGL Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setSize(w, h)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    container.appendChild(renderer.domElement)
    rendererRef.current = renderer

    // CSS2D Renderer for labels
    const labelRenderer = new CSS2DRenderer()
    labelRenderer.setSize(w, h)
    labelRenderer.domElement.style.position = 'absolute'
    labelRenderer.domElement.style.top = '0'
    labelRenderer.domElement.style.pointerEvents = 'none'
    container.appendChild(labelRenderer.domElement)
    labelRendererRef.current = labelRenderer

    // Lights
    const amb = new THREE.AmbientLight(0x404060, 1.5)
    scene.add(amb)
    const dir = new THREE.DirectionalLight(0xffffff, 0.8)
    dir.position.set(10, 20, 15)
    scene.add(dir)

    // Grid helper
    const grid = new THREE.PolarGridHelper(100, 16, 8, 64, 0x333355, 0x222244)
    scene.add(grid)

    // Starfield background
    const stars = new THREE.BufferGeometry()
    const starPositions = new Float32Array(2000 * 3)
    for (let i = 0; i < 2000 * 3; i += 3) {
      starPositions[i] = (Math.random() - 0.5) * 600
      starPositions[i + 1] = (Math.random() - 0.5) * 400
      starPositions[i + 2] = (Math.random() - 0.5) * 400
    }
    stars.setAttribute('position', new THREE.BufferAttribute(starPositions, 3))
    const starMat = new THREE.PointsMaterial({ color: 0xaaaacc, size: 0.5 })
    scene.add(new THREE.Points(stars, starMat))

    // Spheres group
    scene.add(spheresRef.current)

    // Orbit controls
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.autoRotate = true
    controls.autoRotateSpeed = 0.3
    controlsRef.current = controls

    // Animation loop
    function animate() {
      animRef.current = requestAnimationFrame(animate)
      controls.update()
      renderer.render(scene, camera)
      labelRenderer.render(scene, camera)
    }
    animate()

    // Resize
    const handleResize = () => {
      if (!containerRef.current || !cameraRef.current || !rendererRef.current || !labelRendererRef.current) return
      const cw = containerRef.current.clientWidth
      const ch = containerRef.current.clientHeight
      cameraRef.current.aspect = cw / ch
      cameraRef.current.updateProjectionMatrix()
      rendererRef.current.setSize(cw, ch)
      labelRendererRef.current.setSize(cw, ch)
    }
    window.addEventListener('resize', handleResize)

    return () => {
      cancelAnimationFrame(animRef.current)
      window.removeEventListener('resize', handleResize)
      renderer.dispose()
      if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement)
      if (container.contains(labelRenderer.domElement)) container.removeChild(labelRenderer.domElement)
    }
  }, [])

  // Update nodes when data changes
  useEffect(() => {
    const group = spheresRef.current
    if (!group || data.nodes.length === 0) return

    // Clear old spheres
    while (group.children.length > 0) group.remove(group.children[0])

    // Arrange nodes in a circle
    const radius = 60
    data.nodes.forEach((node, i) => {
      const angle = (i / Math.max(data.nodes.length, 1)) * Math.PI * 2
      const x = Math.cos(angle) * radius
      const z = Math.sin(angle) * radius
      const y = 0

      // Sphere
      const size = Math.min(8, 3 + (node.chunks || 1) * 0.3)
      const geo = new THREE.SphereGeometry(size, 32, 32)
      const color = new THREE.Color(typeColor(node.type))
      const mat = new THREE.MeshPhongMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.3,
        shininess: 40,
      })
      const sphere = new THREE.Mesh(geo, mat)
      sphere.position.set(x, y, z)
      sphere.userData = { node }
      group.add(sphere)

      // Label
      const div = document.createElement('div')
      div.textContent = `${node.label} (${node.chunks})`
      div.style.color = '#e2e8f0'
      div.style.fontFamily = 'monospace'
      div.style.fontSize = '10px'
      div.style.fontWeight = '600'
      div.style.textShadow = '0 0 8px rgba(0,0,0,0.8)'
      div.style.whiteSpace = 'nowrap'
      const label = new CSS2DObject(div)
      label.position.set(x, y + size + 4, z)
      group.add(label)

      // Ring
      const ringGeo = new THREE.TorusGeometry(size + 1.5, 0.3, 16, 32)
      const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4 })
      const ring = new THREE.Mesh(ringGeo, ringMat)
      ring.position.set(x, y, z)
      ring.rotation.x = Math.PI / 2
      group.add(ring)
    })

    // Connect nodes with lines (edges)
    if (data.edges.length > 0) {
      data.edges.forEach(edge => {
        const srcNode = data.nodes.find(n => n.id === edge.source)
        const tgtNode = data.nodes.find(n => n.id === edge.target)
        if (!srcNode || !tgtNode) return
        const srcIdx = data.nodes.indexOf(srcNode)
        const tgtIdx = data.nodes.indexOf(tgtNode)
        const srcAngle = (srcIdx / data.nodes.length) * Math.PI * 2
        const tgtAngle = (tgtIdx / data.nodes.length) * Math.PI * 2
        const points = [
          new THREE.Vector3(Math.cos(srcAngle) * radius, 0, Math.sin(srcAngle) * radius),
          new THREE.Vector3(Math.cos(tgtAngle) * radius, 0, Math.sin(tgtAngle) * radius),
        ]
        const lineGeo = new THREE.BufferGeometry().setFromPoints(points)
        const lineMat = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.3 })
        group.add(new THREE.Line(lineGeo, lineMat))
      })
    }
  }, [data])

  // Raycaster for click
  useEffect(() => {
    if (!containerRef.current || !cameraRef.current || !sceneRef.current) return
    const container = containerRef.current
    const raycaster = new THREE.Raycaster()

    function onClick(e: MouseEvent) {
      const rect = container.getBoundingClientRect()
      const x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      const y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(new THREE.Vector2(x, y), cameraRef.current!)
      const hits = raycaster.intersectObjects(spheresRef.current.children, true)
      if (hits.length > 0) {
        let obj = hits[0].object
        while (obj && !(obj as any).userData?.node) obj = obj.parent as THREE.Object3D
        if (obj && (obj as any).userData?.node) {
          setSelectedNode((obj as any).userData.node as GraphNode)
        }
      } else {
        setSelectedNode(null)
      }
    }
    container.addEventListener('click', onClick)
    return () => container.removeEventListener('click', onClick)
  }, [])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', position: 'relative' }}>
      {/* Stats overlay */}
      <div style={{ position: 'absolute', top: 12, left: 12, zIndex: 10, display: 'flex', gap: 12, pointerEvents: 'none' }}>
        {[
          ['Documents', data.nodes.length, '#6366f1'],
          ['Collections', [...new Set(data.nodes.map(n => n.collection))].length, '#22c55e'],
          ['Chunks', data.nodes.reduce((s, n) => s + n.chunks, 0), '#f59e0b'],
        ].map(([label, value, color]) => (
          <div key={label as string} style={{
            background: 'rgba(10,10,20,0.85)', border: `1px solid ${color}33`,
            borderRadius: 6, padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 8,
          }}>
            <span style={{ color: 'var(--text-secondary)', fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{label}</span>
            <span style={{ color: color as string, fontSize: 18, fontWeight: 700, fontFamily: 'var(--mono)' }}>{String(value)}</span>
          </div>
        ))}
      </div>

      {/* Selected node */}
      {selectedNode && (
        <div style={{
          position: 'absolute', bottom: 12, left: 12, right: 12, zIndex: 10,
          background: 'rgba(15,15,30,0.92)', border: '1px solid var(--border)',
          borderRadius: 8, padding: 12, fontFamily: 'var(--mono)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ color: 'var(--text)', fontSize: 13, fontWeight: 600 }}>{selectedNode.label}</span>
            <button onClick={() => setSelectedNode(null)} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 16 }}>×</button>
          </div>
          <div style={{ color: 'var(--text-secondary)', fontSize: 11, marginTop: 4 }}>
            {selectedNode.collection} · {selectedNode.chunks} chunks · {selectedNode.type}
          </div>
          <div style={{ color: 'var(--text-tertiary)', fontSize: 10, marginTop: 2, wordBreak: 'break-all' }}>
            {selectedNode.filePath}
          </div>
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 5, color: 'var(--text-secondary)', fontFamily: 'var(--mono)' }}>
          <div style={{ textAlign: 'center' }}><div style={{ fontSize: 40, marginBottom: 12 }}>🧠</div><div>Cargando knowledge graph...</div></div>
        </div>
      )}

      {/* Empty */}
      {!loading && data.nodes.length === 0 && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 5, color: 'var(--text-secondary)', fontFamily: 'var(--mono)', textAlign: 'center' }}>
          <div>
            <div style={{ fontSize: 48, marginBottom: 12 }}>🧠</div>
            <div style={{ fontSize: 14, marginBottom: 8 }}>No indexed knowledge yet</div>
            <div style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>Ask CORTEX to index a directory to start building your brain.</div>
          </div>
        </div>
      )}

      {/* 3D canvas */}
      <div ref={containerRef} style={{ flex: 1, minHeight: 0, position: 'relative' }} />
    </div>
  )
}