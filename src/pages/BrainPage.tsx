import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import ForceGraph3D from 'three-forcegraph'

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
  weight: number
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
        if (alive) setData(json as GraphData)
      } catch {
        // endpoint may not be available yet
      } finally {
        if (alive) setLoading(false)
      }
    }
    fetchGraph()
    const interval = setInterval(fetchGraph, 15000)
    return () => { alive = false; clearInterval(interval) }
  }, [])

  return { data, loading }
}

export default function BrainGraph() {
  const containerRef = useRef<HTMLDivElement>(null)
  const graphRef = useRef<any>(null)
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null)
  const { data, loading } = useGraphData()

  useEffect(() => {
    if (!containerRef.current || data.nodes.length === 0) return

    const container = containerRef.current
    const w = container.clientWidth
    const h = container.clientHeight

    if (!graphRef.current) {
      const graph = new ForceGraph3D(container)
        .width(w).height(h)
        .backgroundColor('#0a0a1a')
        .nodeLabel((n: any) => `${n.label}\n${n.chunks} chunks · ${n.collection}`)
        .nodeColor((n: any) => n.color || '#94a3b8')
        .nodeVal((n: any) => Math.min(8, 3 + (n.chunks || 1) * 0.5))
        .linkWidth((l: any) => (l.weight || 0.3) * 2)
        .linkColor(() => 'rgba(100, 116, 139, 0.3)')
        .linkDirectionalParticles(2)
        .linkDirectionalParticleWidth(1.5)
        .linkDirectionalParticleColor(() => '#6366f1')
        .linkDirectionalParticleSpeed(0.006)
        .onNodeClick((n: any) => setSelectedNode(n as GraphNode))
        .nodeThreeObject((n: any) => {
          const group = new THREE.Group()
          const geo = new THREE.SphereGeometry(1, 16, 16)
          const mat = new THREE.MeshPhongMaterial({
            color: n.color || '#94a3b8',
            emissive: new THREE.Color(n.color || '#94a3b8'),
            emissiveIntensity: 0.4,
            shininess: 30,
          })
          const sphere = new THREE.Mesh(geo, mat)
          group.add(sphere)
          return group
        })

      // Ambient + directional lights
      const ambLight = new THREE.AmbientLight(0x404060, 1.2)
      graph.scene().add(ambLight)
      const dirLight = new THREE.DirectionalLight(0xffffff, 0.8)
      dirLight.position.set(10, 20, 15)
      graph.scene().add(dirLight)

      graphRef.current = graph
    }

    const gData = {
      nodes: data.nodes.map(n => ({ ...n })),
      links: data.edges.map(e => ({
        source: e.source,
        target: e.target,
        weight: e.weight,
      })),
    }

    const graph = graphRef.current
    graph.graphData(gData)

    // Auto-rotate slowly
    const dist = 200
    graph.cameraPosition({ x: dist * 0.6, y: dist * 0.3, z: dist })

    const handleResize = () => {
      if (containerRef.current) {
        graph.width(containerRef.current.clientWidth)
        graph.height(containerRef.current.clientHeight)
      }
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [data])

  const stats = {
    documents: data.nodes.length,
    collections: [...new Set(data.nodes.map(n => n.collection))].length,
    totalChunks: data.nodes.reduce((s, n) => s + n.chunks, 0),
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', position: 'relative' }}>
      {/* Stats overlay */}
      <div style={{
        position: 'absolute', top: 12, left: 12, zIndex: 10,
        display: 'flex', gap: 16, pointerEvents: 'none',
      }}>
        <StatBadge label="Documents" value={stats.documents} color="#6366f1" />
        <StatBadge label="Collections" value={stats.collections} color="#22c55e" />
        <StatBadge label="Chunks" value={stats.totalChunks} color="#f59e0b" />
      </div>

      {/* Selected node info */}
      {selectedNode && (
        <div style={{
          position: 'absolute', bottom: 12, left: 12, right: 12, zIndex: 10,
          background: 'rgba(15,15,30,0.92)', border: '1px solid var(--border)',
          borderRadius: 8, padding: 12, fontFamily: 'var(--mono)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ color: 'var(--text)', fontSize: 13, fontWeight: 600 }}>
              {selectedNode.label}
            </span>
            <button onClick={() => setSelectedNode(null)}
              style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 16 }}>
              ×
            </button>
          </div>
          <div style={{ color: 'var(--text-secondary)', fontSize: 11, marginTop: 4 }}>
            {selectedNode.collection} · {selectedNode.chunks} chunks · {selectedNode.type}
          </div>
          <div style={{ color: 'var(--text-tertiary)', fontSize: 10, marginTop: 2, wordBreak: 'break-all' }}>
            {selectedNode.filePath}
          </div>
        </div>
      )}

      {/* Loading / empty state */}
      {loading && (
        <div style={{
          position: 'absolute', inset: 0, display: 'flex',
          alignItems: 'center', justifyContent: 'center', zIndex: 5,
          color: 'var(--text-secondary)', fontFamily: 'var(--mono)',
        }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>🧠</div>
            <div>Cargando knowledge graph...</div>
          </div>
        </div>
      )}

      {!loading && data.nodes.length === 0 && (
        <div style={{
          position: 'absolute', inset: 0, display: 'flex',
          alignItems: 'center', justifyContent: 'center', zIndex: 5,
          color: 'var(--text-secondary)', fontFamily: 'var(--mono)',
          textAlign: 'center',
        }}>
          <div>
            <div style={{ fontSize: 48, marginBottom: 12 }}>🧠</div>
            <div style={{ fontSize: 14, marginBottom: 8 }}>No indexed knowledge yet</div>
            <div style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
              Ask CORTEX to index a directory or file to start building your brain.
            </div>
          </div>
        </div>
      )}

      {/* 3D canvas */}
      <div ref={containerRef} style={{ flex: 1, minHeight: 0 }} />
    </div>
  )
}

function StatBadge({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div style={{
      background: 'rgba(10,10,20,0.85)', border: `1px solid ${color}33`,
      borderRadius: 6, padding: '6px 12px',
      display: 'flex', alignItems: 'center', gap: 8,
    }}>
      <span style={{ color: 'var(--text-secondary)', fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
        {label}
      </span>
      <span style={{ color, fontSize: 18, fontWeight: 700, fontFamily: 'var(--mono)' }}>
        {value}
      </span>
    </div>
  )
}
