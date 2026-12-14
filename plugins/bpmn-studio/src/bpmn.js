/**
 * BPMN 2.0 XML export. The document opens in bpmn.io and Camunda Modeler: the
 * process carries lanes, typed flow nodes, sequence flows with condition
 * expressions, and a complete BPMN DI section computed by the shared layout.
 */

const PLATFORM_KIND_LABELS = {
  'third-party': '第三方系统',
  'internal-system': '内部系统',
  offline: '线下',
  'pc-browser': 'PC 浏览器',
  mobile: '手机移动端',
  pda: '工业 PDA',
  phone: '电话',
  kiosk: '自助终端',
  wechat: '微信',
  api: 'API',
  other: '其他平台',
}
const DOCUMENT_LABELS = {
  management: '管理单据',
  operation: '作业单据',
  financial: '财务单据',
  other: '其他单据',
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function docText(node, model) {
  const platform = (model.platforms ?? []).find(entry => entry.id === node.platform)
  const position = (model.positions ?? []).find(entry => entry.id === node.position)
  const department = position === undefined ? undefined : (model.departments ?? []).find(entry => entry.id === position.department)
  const role = position === undefined ? undefined : (model.roles ?? []).find(entry => entry.id === position.role)
  const form = model.forms.find(entry => entry.id === node.form)
  const lines = []
  if (node.description) lines.push(node.description)
  if (platform) lines.push(`平台: ${platform.name}（${PLATFORM_KIND_LABELS[platform.kind] ?? platform.kind}${platform.integration ? `，集成: ${platform.integration}` : ''}）`)
  if (department) lines.push(`部门: ${department.name}`)
  if (position) lines.push(`职位: ${position.name}`)
  if (role) lines.push(`责任角色: ${role.name}`)
  if (form) lines.push(`表单: ${form.name}（${(form.fields ?? []).length} 个字段）`)
  if (node.sla) lines.push(`时限: ${node.sla}`)
  for (const rule of node.rules ?? []) {
    lines.push(`规则[${rule.kind}] ${rule.name}: ${rule.condition ? `当 ${rule.condition} 时，` : ''}${rule.action}${rule.exception ? `；异常: ${rule.exception}` : ''}`)
  }
  for (const document of node.documents ?? []) {
    const timing = document.timing ? `（${document.timing}）` : ''
    const code = document.code ? `，编号: ${document.code}` : ''
    const fields = (document.fields ?? []).map(field => `${field.label}(${field.type}${field.required ? ',必填' : ''})`).join('、')
    const fieldText = fields === '' ? '' : `；字段: ${fields}`
    lines.push(`单据[${DOCUMENT_LABELS[document.category] ?? document.category}] ${document.name}${timing}${code}${fieldText}`)
  }
  return lines.join('\n')
}

function elementName(node, platform) {
  switch (node.kind) {
    case 'start': return 'bpmn:startEvent'
    case 'end': return 'bpmn:endEvent'
    case 'decision': return 'bpmn:exclusiveGateway'
    case 'parallel': return 'bpmn:parallelGateway'
    case 'timer':
    case 'message':
      return 'bpmn:intermediateCatchEvent'
    case 'subprocess': return 'bpmn:subProcess'
    default:
      if (platform === undefined) return 'bpmn:task'
      if (platform.kind === 'third-party' || platform.kind === 'internal-system' || platform.kind === 'api') return 'bpmn:serviceTask'
      if (platform.kind === 'offline') return 'bpmn:manualTask'
      if (platform.kind === 'pc-browser' || platform.kind === 'mobile' || platform.kind === 'pda'
        || platform.kind === 'phone' || platform.kind === 'kiosk' || platform.kind === 'wechat') return 'bpmn:userTask'
      return 'bpmn:task'
  }
}

/**
 * Render the process as BPMN 2.0 XML with DI.
 * @param model - normalized process document.
 * @param layout - geometry from {@link computeLayout}.
 * @returns the XML document text.
 */
export function toBpmnXml(model, layout) {
  const nodes = Array.isArray(model.nodes) ? model.nodes : []
  const flows = Array.isArray(model.flows) ? model.flows : []
  const nodeById = new Map(nodes.map(node => [node.id, node]))
  const incoming = new Map()
  const outgoing = new Map()
  for (const flow of flows) {
    if (!nodeById.has(flow.from) || !nodeById.has(flow.to)) continue
    const incomingList = incoming.get(flow.to) ?? []
    incomingList.push(flow.id)
    incoming.set(flow.to, incomingList)
    const outgoingList = outgoing.get(flow.from) ?? []
    outgoingList.push(flow.id)
    outgoing.set(flow.from, outgoingList)
  }

  const processId = `Process_${model.id}`
  const platformById = new Map((model.platforms ?? []).map(platform => [platform.id, platform]))
  const laneByKey = new Map()
  for (const lane of layout.lanes) {
    laneByKey.set(lane.key, `Lane_${lane.key.replace(/[^A-Za-z0-9_-]/g, '_')}`)
  }

  const body = []
  for (const node of nodes) {
    const element = elementName(node, platformById.get(node.platform))
    const id = `Node_${node.id}`
    const attrs = [`id="${escapeXml(id)}"`, `name="${escapeXml(node.name)}"`]
    if (element === 'bpmn:exclusiveGateway') {
      const fallback = flows.find(flow => flow.from === node.id && flow.isDefault)
      if (fallback) attrs.push(`default="Flow_${escapeXml(fallback.id)}"`)
    }
    const children = [`<bpmn:documentation>${escapeXml(docText(node, model))}</bpmn:documentation>`]
    for (const flowId of incoming.get(node.id) ?? []) children.push(`<bpmn:incoming>Flow_${escapeXml(flowId)}</bpmn:incoming>`)
    for (const flowId of outgoing.get(node.id) ?? []) children.push(`<bpmn:outgoing>Flow_${escapeXml(flowId)}</bpmn:outgoing>`)
    if (node.kind === 'timer') children.push(`<bpmn:timerEventDefinition id="Timer_${escapeXml(node.id)}" />`)
    if (node.kind === 'message') children.push(`<bpmn:messageEventDefinition id="Message_${escapeXml(node.id)}" />`)
    body.push(`    <${element} ${attrs.join(' ')}>${children.join('')}</${element}>`)
  }

  for (const flow of flows) {
    if (!nodeById.has(flow.from) || !nodeById.has(flow.to)) continue
    const name = flow.condition || flow.label || (flow.isDefault ? '其他情况' : '')
    const attrs = [
      `id="Flow_${escapeXml(flow.id)}"`,
      name === '' ? '' : `name="${escapeXml(name)}"`,
      `sourceRef="Node_${escapeXml(flow.from)}"`,
      `targetRef="Node_${escapeXml(flow.to)}"`,
    ].filter(Boolean)
    if (flow.condition && !flow.isDefault) {
      body.push(`    <bpmn:sequenceFlow ${attrs.join(' ')}><bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${escapeXml(flow.condition)}</bpmn:conditionExpression></bpmn:sequenceFlow>`)
    } else {
      body.push(`    <bpmn:sequenceFlow ${attrs.join(' ')} />`)
    }
  }

  const laneRefs = new Map()
  for (const lane of layout.lanes) {
    laneRefs.set(lane.key, lane.nodes.map(node => `Node_${node.id}`))
  }
  const lanes = layout.lanes.map(lane => {
    const refs = (laneRefs.get(lane.key) ?? []).map(ref => `<bpmn:flowNodeRef>${escapeXml(ref)}</bpmn:flowNodeRef>`).join('')
    return `      <bpmn:lane id="${laneByKey.get(lane.key)}" name="${escapeXml(lane.label)}">${refs}</bpmn:lane>`
  })

  const shapes = []
  for (const lane of layout.lanes) {
    shapes.push(`      <bpmndi:BPMNShape id="${laneByKey.get(lane.key)}_di" bpmnElement="${laneByKey.get(lane.key)}" isHorizontal="true">
        <dc:Bounds x="0" y="${lane.y}" width="${layout.width}" height="${lane.height}" />
      </bpmndi:BPMNShape>`)
  }
  for (const node of layout.nodes) {
    shapes.push(`      <bpmndi:BPMNShape id="Node_${escapeXml(node.id)}_di" bpmnElement="Node_${escapeXml(node.id)}">
        <dc:Bounds x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" />
        <bpmndi:BPMNLabel />
      </bpmndi:BPMNShape>`)
  }

  const edges = layout.edges.map(edge => {
    const waypoints = edge.points.map(point => `<di:waypoint x="${point[0]}" y="${point[1]}" />`).join('')
    return `      <bpmndi:BPMNEdge id="Flow_${escapeXml(edge.id)}_di" bpmnElement="Flow_${escapeXml(edge.id)}">${waypoints}</bpmndi:BPMNEdge>`
  })

  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" id="Definitions_${escapeXml(model.id)}" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="${escapeXml(processId)}" name="${escapeXml(model.name)}" isExecutable="false">
    <bpmn:documentation>${escapeXml(model.description)}</bpmn:documentation>
    <bpmn:laneSet id="LaneSet_1">
${lanes.join('\n')}
    </bpmn:laneSet>
${body.join('\n')}
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_1">
    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="${escapeXml(processId)}">
${shapes.join('\n')}
${edges.join('\n')}
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`
}
