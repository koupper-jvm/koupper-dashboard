import { useState, useEffect } from 'react'

export interface NodeMetrics {
  cpuPercent: number
  ramUsedPercent: number
  ramTotalGb: number
  diskUsedPercent: number
  diskTotalGb: number
  load1m: number
  load5m: number
  load15m: number
  uptimeSeconds: number
  temperatureC: number
}

export interface NodeInfo {
  host: string
  status: string
  role: string
  agents: string[]
  registeredAt: string
  lastSeenAt?: string
  sshUser?: string
  sshPassword?: string
  sshKeyPath?: string
  workspacePath?: string
  llmUrl?: string
  llmModel?: string
  metrics?: NodeMetrics
}

export function useNodes(refreshTick?: number) {
  const [nodes, setNodes] = useState<NodeInfo[]>([])

  useEffect(() => {
    const fetch_ = () => {
      fetch('/api/nodes')
        .then(r => r.json())
        .then(d => { if (d.ok) setNodes(d.nodes ?? []) })
        .catch(() => {})
    }
    fetch_()
    const id = setInterval(fetch_, 10_000)
    return () => clearInterval(id)
  }, [refreshTick])

  return nodes
}
