/**
 * Deterministic swimlane layout shared by the BPMN diagram export and the Web
 * panel. Ranks follow the longest path from a start node, lanes follow the
 * responsible department position (or platform, or an unassigned lane), and
 * every member node of a group keeps its position while the group becomes a
 * labelled frame.
 */

import { SYSTEM_PLATFORM_KINDS } from './model.js'

const SYSTEM_PLATFORMS = new Set(SYSTEM_PLATFORM_KINDS)

const COL_WIDTH = 248
const ROW_HEIGHT = 64
const LANE_MIN_HEIGHT = 96
const PAD_X = 190
const PAD_TOP = 48
const LANE_HEADER = 28
const NODE_W = 176
const NODE_H = 52
const EVENT_SIZE = 34
const GATEWAY_SIZE = 48

function widthOf(node) {
  if (node.kind === 'start' || node.kind === 'end') return EVENT_SIZE
  if (node.kind === 'decision' || node.kind === 'parallel') return GATEWAY_SIZE
  return NODE_W
}

function heightOf(node) {
  if (node.kind === 'start' || node.kind === 'end') return EVENT_SIZE
  if (node.kind === 'decision' || node.kind === 'parallel') return GATEWAY_SIZE
  return NODE_H
}

function laneKeyOf(node, owner, platformById) {
  if (owner.position) return `position:${owner.position}`
  const platform = owner.platform ? platformById.get(owner.platform) : undefined
  if (platform !== undefined && SYSTEM_PLATFORMS.has(platform.kind)) return 'system'
  return 'unassigned'
}

/**
 * Resolve the department position and platform a node belongs to. Explicit
 * fields win; events and gateways without an owner inherit from connected
 * nodes so they sit in the lane of the step they belong to instead of an
 * "unassigned" lane.
 * @param model - normalized process document.
 * @returns map from node id to `{ position, platform }` ids, possibly empty.
 */
export function inferNodeOwners(model) {
  const nodes = Array.isArray(model.nodes) ? model.nodes : []
  const flows = Array.isArray(model.flows) ? model.flows : []
  const positionIds = new Set((model.positions ?? []).map(position => position.id))
  const platformById = new Map((model.platforms ?? []).map(platform => [platform.id, platform]))
  const incoming = new Map(nodes.map(node => [node.id, []]))
  const outgoing = new Map(nodes.map(node => [node.id, []]))
  for (const flow of flows) {
    if (!incoming.has(flow.to) || !outgoing.has(flow.from)) continue
    outgoing.get(flow.from).push(flow.to)
    incoming.get(flow.to).push(flow.from)
  }

  const owners = new Map()
  for (const node of nodes) {
    owners.set(node.id, {
      position: typeof node.position === 'string' && positionIds.has(node.position) ? node.position : '',
      platform: typeof node.platform === 'string' && platformById.has(node.platform) ? node.platform : '',
    })
  }

  const candidatesFor = (node) => {
    const outgoingIds = outgoing.get(node.id) ?? []
    if (node.kind === 'start') return outgoingIds
    return [...(incoming.get(node.id) ?? []), ...outgoingIds]
  }

  let changed = true
  while (changed) {
    changed = false
    for (const node of nodes) {
      const owner = owners.get(node.id)
      if (!owner.platform) {
        for (const neighbor of candidatesFor(node)) {
          const neighborOwner = owners.get(neighbor)
          if (neighborOwner?.platform) {
            owner.platform = neighborOwner.platform
            changed = true
            break
          }
        }
      }
      const platform = owner.platform ? platformById.get(owner.platform) : undefined
      const systemOwned = platform !== undefined && SYSTEM_PLATFORMS.has(platform.kind)
      if (!owner.position && !systemOwned) {
        for (const neighbor of candidatesFor(node)) {
          const neighborOwner = owners.get(neighbor)
          if (neighborOwner?.position) {
            owner.position = neighborOwner.position
            changed = true
            break
          }
        }
      }
    }
  }
  return owners
}

function ranksOf(nodes, flows) {
  const ids = new Set(nodes.map(node => node.id))
  const edges = flows.filter(flow => ids.has(flow.from) && ids.has(flow.to))
  const outgoing = new Map()
  for (const node of nodes) outgoing.set(node.id, [])
  for (const flow of edges) outgoing.get(flow.from).push(flow.to)

  // Break cycles by marking DFS back edges; ranks then follow the remaining DAG.
  // Without this, a cycle keeps increasing ranks until the guard limit and
  // collapses most of the diagram into the last columns.
  const state = new Map()
  const backEdges = new Set()
  const order = [...nodes].sort((a, b) => {
    if (a.kind === 'start' && b.kind !== 'start') return -1
    if (b.kind === 'start' && a.kind !== 'start') return 1
    return String(a.id).localeCompare(String(b.id))
  })
  const visit = (id) => {
    state.set(id, 1)
    for (const next of outgoing.get(id) ?? []) {
      const nextState = state.get(next) ?? 0
      if (nextState === 1) {
        backEdges.add(`${id}->${next}`)
        continue
      }
      if (nextState === 0) visit(next)
    }
    state.set(id, 2)
  }
  for (const node of order) if ((state.get(node.id) ?? 0) === 0) visit(node.id)

  const indegree = new Map(nodes.map(node => [node.id, 0]))
  const dagOutgoing = new Map(nodes.map(node => [node.id, []]))
  for (const flow of edges) {
    if (backEdges.has(`${flow.from}->${flow.to}`)) continue
    dagOutgoing.get(flow.from).push(flow.to)
    indegree.set(flow.to, (indegree.get(flow.to) ?? 0) + 1)
  }

  const rank = new Map(nodes.map(node => [node.id, 0]))
  const queue = nodes.filter(node => (indegree.get(node.id) ?? 0) === 0).map(node => node.id)
  while (queue.length > 0) {
    const current = queue.shift()
    const base = rank.get(current) ?? 0
    for (const next of dagOutgoing.get(current) ?? []) {
      if ((rank.get(next) ?? 0) < base + 1) rank.set(next, base + 1)
      const remaining = (indegree.get(next) ?? 0) - 1
      indegree.set(next, remaining)
      if (remaining === 0) queue.push(next)
    }
  }
  return rank
}

function labelAnchor(points) {
  let best = null
  for (let index = 0; index < points.length - 1; index += 1) {
    const [x1, y1] = points[index]
    const [x2, y2] = points[index + 1]
    const length = Math.hypot(x2 - x1, y2 - y1)
    if (best === null || length > best.length) {
      best = { length, x: (x1 + x2) / 2, y: (y1 + y2) / 2 }
    }
  }
  return best === null ? [0, 0] : [best.x, best.y]
}

const CORNERS = [
  { name: 'right', angle: 0 },
  { name: 'bottom', angle: Math.PI / 2 },
  { name: 'left', angle: Math.PI },
  { name: 'top', angle: -Math.PI / 2 },
]

function angularDistance(a, b) {
  const delta = Math.abs(a - b) % (2 * Math.PI)
  return Math.min(delta, 2 * Math.PI - delta)
}

/**
 * Compute lane, node, edge, and group geometry.
 * @param model - normalized process document.
 * @returns absolute geometry; top-level `width` and `height` bound every shape.
 */
export function computeLayout(model) {
  const nodes = Array.isArray(model.nodes) ? model.nodes : []
  const flows = Array.isArray(model.flows) ? model.flows : []
  const departments = Array.isArray(model.departments) ? model.departments : []
  const positions = Array.isArray(model.positions) ? model.positions : []
  const platforms = Array.isArray(model.platforms) ? model.platforms : []
  const roles = Array.isArray(model.roles) ? model.roles : []
  const groups = Array.isArray(model.groups) ? model.groups : []
  const rank = ranksOf(nodes, flows)
  const owners = inferNodeOwners(model)

  const lanes = []
  const laneIndex = new Map()
  const departmentById = new Map(departments.map(department => [department.id, department]))
  const positionById = new Map(positions.map(position => [position.id, position]))
  const platformById = new Map(platforms.map(platform => [platform.id, platform]))
  const roleById = new Map(roles.map(role => [role.id, role]))
  const laneMembers = new Map()

  for (const node of nodes) {
    const owner = owners.get(node.id) ?? { position: node.position ?? '', platform: node.platform ?? '' }
    const key = laneKeyOf(node, owner, platformById)
    if (!laneMembers.has(key)) laneMembers.set(key, [])
    laneMembers.get(key).push(node)
  }

  const laneOrder = []
  for (const position of positions) {
    const key = `position:${position.id}`
    if (laneMembers.has(key)) laneOrder.push(key)
  }
  if (laneMembers.has('system')) laneOrder.push('system')
  if (laneMembers.has('unassigned')) laneOrder.push('unassigned')

  let y = PAD_TOP
  for (const key of laneOrder) {
    const members = laneMembers.get(key) ?? []
    const slots = new Map()
    for (const node of members) {
      const rankValue = rank.get(node.id) ?? 0
      slots.set(rankValue, (slots.get(rankValue) ?? 0) + 1)
    }
    const maxSlot = Math.max(0, ...slots.values())
    const height = Math.max(LANE_MIN_HEIGHT, maxSlot * ROW_HEIGHT + 24)
    const entry = {
      key,
      label: key === 'unassigned'
        ? '未分配'
        : key === 'system'
          ? '系统平台'
        : key.startsWith('position:')
          ? (() => {
            const position = positionById.get(key.slice('position:'.length))
            const department = position === undefined ? undefined : departmentById.get(position.department)
            const role = position === undefined ? undefined : roleById.get(position.role)
            return position === undefined
              ? key.slice('position:'.length)
              : `${department?.name ?? position.department} / ${position.name} / ${role?.name ?? position.role}`
          })()
          : key,
      kind: key === 'unassigned' ? 'unassigned' : key === 'system' ? 'system' : 'position',
      y,
      height,
      nodes: [],
    }
    lanes.push(entry)
    laneIndex.set(key, entry)
    y += height + 8
  }

  const placed = new Map()
  const laneCounters = new Map()
  const sorted = [...nodes].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0) || String(a.id).localeCompare(String(b.id)))
  for (const node of sorted) {
    const owner = owners.get(node.id) ?? { position: node.position ?? '', platform: node.platform ?? '' }
    const key = laneKeyOf(node, owner, platformById)
    const lane = laneIndex.get(key)
    if (lane === undefined) continue
    const slotKey = `${key}:${rank.get(node.id) ?? 0}`
    const slot = laneCounters.get(slotKey) ?? 0
    laneCounters.set(slotKey, slot + 1)
    const width = widthOf(node)
    const height = heightOf(node)
    const cx = PAD_X + (rank.get(node.id) ?? 0) * COL_WIDTH + COL_WIDTH / 2 - 24
    // Center nodes vertically inside their row so nodes of different heights
    // in the same lane share one horizontal center line and connect straight.
    const centerY = lane.y + 22 + slot * ROW_HEIGHT + NODE_H / 2
    const cy = centerY - height / 2
    const item = {
      id: node.id,
      name: node.name,
      kind: node.kind,
      platform: owner.platform,
      platformName: platformById.get(owner.platform)?.name ?? '',
      platformKind: platformById.get(owner.platform)?.kind ?? 'other',
      position: owner.position,
      positionName: positionById.get(owner.position)?.name ?? '',
      departmentName: departmentById.get(positionById.get(owner.position)?.department)?.name ?? '',
      roleName: roleById.get(positionById.get(owner.position)?.role)?.name ?? '',
      form: node.form ?? '',
      ruleCount: (node.rules ?? []).length,
      docCount: (node.documents ?? []).length,
      lane: key,
      rank: rank.get(node.id) ?? 0,
      x: Math.round(cx - width / 2),
      y: Math.round(cy),
      width,
      height,
    }
    placed.set(node.id, item)
    lane.nodes.push(item)
  }

  const edges = []
  const outgoingBySource = new Map()
  for (const flow of flows) {
    if (!placed.has(flow.from) || !placed.has(flow.to)) continue
    const list = outgoingBySource.get(flow.from) ?? []
    list.push(flow)
    outgoingBySource.set(flow.from, list)
  }
  const gatewayPorts = new Map()
  for (const [sourceId, siblings] of outgoingBySource) {
    const source = placed.get(sourceId)
    if (source === undefined || (source.kind !== 'decision' && source.kind !== 'parallel')) continue
    const centerX = source.x + source.width / 2
    const centerY = source.y + source.height / 2
    const half = source.width / 2 - 1
    const corners = {
      right: [centerX + half, centerY],
      bottom: [centerX, centerY + half],
      left: [centerX - half, centerY],
      top: [centerX, centerY - half],
    }
    const usedCorners = new Set()
    for (const sibling of siblings) {
      const target = placed.get(sibling.to)
      if (target === undefined) continue
      const backward = target.x <= source.x
      const targetAngle = Math.atan2(
        target.y + target.height / 2 - centerY,
        target.x + target.width / 2 - centerX,
      )
      const candidates = CORNERS
        .filter(corner => !(backward && corner.name === 'left'))
        .map(corner => ({ corner, distance: angularDistance(corner.angle, targetAngle) }))
        .sort((a, b) => a.distance - b.distance)
      const choice = candidates.find(item => !usedCorners.has(item.corner.name))
      if (choice !== undefined) {
        usedCorners.add(choice.corner.name)
        gatewayPorts.set(sibling.id, corners[choice.corner.name])
      } else {
        const cos = Math.cos(targetAngle)
        const sin = Math.sin(targetAngle)
        const radius = half / (Math.abs(cos) + Math.abs(sin))
        gatewayPorts.set(sibling.id, [centerX + cos * radius, centerY + sin * radius])
      }
    }
  }
  for (const flow of flows) {
    const from = placed.get(flow.from)
    const to = placed.get(flow.to)
    if (from === undefined || to === undefined) continue
    const backward = to.x <= from.x
    const siblings = outgoingBySource.get(flow.from) ?? [flow]
    const spacing = Math.min(10, from.height / (siblings.length + 1))
    const sourceCenterY = from.y + from.height / 2
    const alignedIndex = siblings.length > 1
      ? siblings.findIndex(sibling => {
        const target = placed.get(sibling.to)
        return target !== undefined && Math.abs(target.y + target.height / 2 - sourceCenterY) < 0.5
      })
      : -1
    let offset = 0
    if (siblings.length > 1) {
      if (alignedIndex === -1) {
        offset = (siblings.indexOf(flow) - (siblings.length - 1) / 2) * spacing
      } else if (siblings.indexOf(flow) !== alignedIndex) {
        let slot = 1
        for (let index = 0; index < siblings.length; index += 1) {
          if (index === alignedIndex) continue
          if (index === siblings.indexOf(flow)) break
          slot += 1
        }
        offset = (slot % 2 === 1 ? 1 : -1) * Math.ceil(slot / 2) * spacing
      }
    }
    const gateway = from.kind === 'decision' || from.kind === 'parallel'
    let startX
    let startY
    if (gateway) {
      const port = gatewayPorts.get(flow.id)
      if (port !== undefined) {
        startX = port[0]
        startY = port[1]
      } else {
        startX = from.x + from.width / 2
        startY = from.y + from.height / 2
      }
    } else if (from.kind === 'start' || from.kind === 'end') {
      startY = from.y + from.height / 2 + offset
      const radius = from.width / 2
      startX = from.x + radius + Math.sqrt(Math.max(0, radius * radius - offset * offset))
    } else {
      startY = from.y + from.height / 2 + offset
      startX = from.x + from.width
    }
    const endX = to.kind === 'decision' || to.kind === 'parallel' ? to.x + 1 : to.x
    const endY = to.y + to.height / 2
    let points
    if (backward) {
      const dip = Math.max(from.y, to.y) + Math.max(from.height, to.height) / 2 + 42
      points = [
        [startX, startY],
        [startX + 34, startY],
        [startX + 34, dip],
        [endX - 34, dip],
        [endX - 34, endY],
        [endX, endY],
      ]
    } else if (Math.abs(startY - endY) < 0.5) {
      points = [[startX, startY], [endX, endY]]
    } else {
      const mid = (startX + endX) / 2
      points = [[startX, startY], [mid, startY], [mid, endY], [endX, endY]]
    }
    edges.push({
      id: flow.id,
      from: flow.from,
      to: flow.to,
      condition: flow.condition ?? '',
      label: flow.label ?? '',
      isDefault: flow.isDefault === true,
      points,
      labelAt: labelAnchor(points),
    })
  }

  const groupGeometry = []
  for (const group of groups) {
    const members = (group.nodeIds ?? []).map(nodeId => placed.get(nodeId)).filter(Boolean)
    if (members.length === 0) continue
    const minX = Math.min(...members.map(member => member.x)) - 18
    const minY = Math.min(...members.map(member => member.y)) - 12
    const maxX = Math.max(...members.map(member => member.x + member.width)) + 18
    const maxY = Math.max(...members.map(member => member.y + member.height)) + 12
    groupGeometry.push({
      id: group.id,
      name: group.name,
      kind: group.kind,
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    })
  }

  const contentWidth = PAD_X * 2 + (Math.max(0, ...nodes.map(node => rank.get(node.id) ?? 0)) + 1) * COL_WIDTH
  const width = Math.max(720, Math.max(0, ...groupGeometry.map(group => group.x + group.width)) + PAD_X, contentWidth)
  const height = Math.max(320, y + 32, Math.max(0, ...groupGeometry.map(group => group.y + group.height)) + PAD_TOP)

  return {
    width: Math.ceil(width),
    height: Math.ceil(height),
    headerWidth: PAD_X,
    laneHeader: LANE_HEADER,
    nodes: [...placed.values()].sort((a, b) => a.x - b.x || a.y - b.y),
    lanes,
    edges,
    groups: groupGeometry.sort((a, b) => b.width * b.height - a.width * a.height),
  }
}

/**
 * Render a compact text diagram of the process ranks, used in tool results.
 * @param layout - value returned by {@link computeLayout}.
 * @returns one line per rank.
 */
export function layoutDigest(layout) {
  const byRank = new Map()
  for (const node of layout.nodes) {
    const list = byRank.get(node.rank) ?? []
    list.push(node.name)
    byRank.set(node.rank, list)
  }
  return [...byRank.entries()].sort((a, b) => a[0] - b[0]).map(([rankValue, names]) => `${rankValue}: ${names.join(' | ')}`).join('\n')
}
