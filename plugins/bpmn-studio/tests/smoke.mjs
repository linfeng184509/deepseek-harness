import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { inflateRawSync } from 'node:zlib'

import { editModel, applyOps, normalizeModel } from '../src/model.js'
import { evaluate } from '../src/validate.js'
import { computeLayout } from '../src/layout.js'
import { toBpmnXml } from '../src/bpmn.js'
import { toRequirementMarkdown } from '../src/markdown.js'
import { toWordDocument } from '../src/docx.js'
import { toDataDictionaryCsv, toErMermaid, toErSvg } from '../src/er.js'
import { listProcesses, readProcess, writeArtifacts } from '../src/files.js'

function unzip(buffer) {
  let eocd = -1
  for (let index = buffer.length - 22; index >= 0; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054B50) {
      eocd = index
      break
    }
  }
  assert.ok(eocd >= 0, 'docx must contain an end-of-central-directory record')
  const count = buffer.readUInt16LE(eocd + 10)
  const centralOffset = buffer.readUInt32LE(eocd + 16)
  const entries = new Map()
  let offset = centralOffset
  for (let index = 0; index < count; index += 1) {
    assert.equal(buffer.readUInt32LE(offset), 0x02014B50)
    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8')
    const localNameLength = buffer.readUInt16LE(localOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize)
    entries.set(name, method === 8 ? inflateRawSync(compressed) : compressed)
    offset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

const ops = [
  {
    op: 'set-process',
    name: '订单履约',
    description: '从销售录单到仓库发货的完整闭环。',
    goal: '订单 24 小时内完成出库。',
    domain: '订单履约',
    triggers: [{ name: '客户下单', kind: 'event', detail: '电商平台支付成功后触发' }],
  },
  { op: 'upsert-role', id: 'sales', name: '销售', kind: 'internal', duties: '录入并确认订单' },
  { op: 'upsert-role', id: 'warehouse', name: '仓库', kind: 'internal', duties: '复核与发货' },
  { op: 'upsert-role', id: 'finance', name: '财务', kind: 'internal', duties: '异常订单审批' },
  { op: 'upsert-department', id: 'dept-sales', name: '销售部', description: '负责客户订单' },
  { op: 'upsert-department', id: 'dept-warehouse', name: '仓储部', description: '负责复核与发货' },
  { op: 'upsert-department', id: 'dept-finance', name: '财务部', description: '负责审批与结算' },
  { op: 'upsert-position', id: 'pos-sales', name: '销售专员', department: 'dept-sales', role: 'sales', duties: '录入订单' },
  { op: 'upsert-position', id: 'pos-warehouse', name: '仓库作业员', department: 'dept-warehouse', role: 'warehouse', duties: '扫描复核与线下处理' },
  { op: 'upsert-position', id: 'pos-finance', name: '财务审批员', department: 'dept-finance', role: 'finance', duties: '审批异常订单' },
  { op: 'upsert-platform', id: 'erp', name: 'SAP ERP', kind: 'third-party', integration: 'api', endpoint: '/api/orders' },
  { op: 'upsert-platform', id: 'wms', name: 'WMS 仓储系统', kind: 'third-party', integration: 'message' },
  { op: 'upsert-platform', id: 'pc', name: 'PC 浏览器', kind: 'pc-browser' },
  { op: 'upsert-platform', id: 'pda', name: '工业 PDA', kind: 'pda' },
  { op: 'upsert-platform', id: 'offline', name: '线下', kind: 'offline' },
  {
    op: 'upsert-form', id: 'order-form', name: '订单录入表单',
    fields: [
      { id: 'orderNo', label: '订单号', type: 'string', required: true, source: 'api' },
      { id: 'amount', label: '订单金额', type: 'number', required: true, source: 'api', rules: '大于 0' },
      { id: 'channel', label: '来源渠道', type: 'enum', required: true, source: 'system', options: ['天猫', '京东', '自营'] },
    ],
  },
  { op: 'upsert-form', id: 'check-form', name: '复核表单', fields: [{ id: 'sku', label: 'SKU 条码', type: 'string', required: true, source: 'device' }] },
  { op: 'upsert-form', id: 'finance-form', name: '财务审批表单', fields: [{ id: 'decision', label: '审批结论', type: 'enum', required: true, options: ['通过', '拒绝'] }] },
  {
    op: 'upsert-node', id: 'start', name: '客户下单', kind: 'start', platform: 'pc', position: 'pos-sales',
    description: '电商平台支付成功，订单进入履约。',
  },
  {
    op: 'upsert-node', id: 'entry', name: '销售录单', kind: 'task', platform: 'pc', position: 'pos-sales', form: 'order-form',
    description: '核对订单信息并提交。',
    documents: [
      {
        name: '订单确认单', category: 'management', timing: '录单提交时', code: 'SO-{yyyyMMdd}-{seq}',
        fields: [
          { label: '订单号', type: 'string', required: true },
          { label: '客户名称', type: 'string', required: true },
        ],
      },
    ],
    rules: [
      { name: '金额校验', kind: 'validation', condition: '订单金额 <= 0', action: '拒绝提交并提示', exception: '人工修正后重新提交' },
      { name: '时限', kind: 'sla', action: '2 小时内完成录单' },
    ],
  },
  {
    op: 'upsert-node', id: 'lock', name: 'ERP 锁库', kind: 'task', platform: 'erp',
    description: '调用 ERP 接口锁定库存。',
    rules: [{ name: '库存不足', kind: 'exception', condition: '可用库存 < 订单数量', action: '转异常处理节点', exception: '通知销售与仓库' }],
  },
  {
    op: 'upsert-node', id: 'check', name: 'PDA 复核', kind: 'task', platform: 'pda', position: 'pos-warehouse', form: 'check-form',
    description: '仓库按波次扫描复核。',
    documents: [{
      name: '复核单', category: 'operation', timing: '复核完成时',
      fields: [
        { label: 'SKU 条码', type: 'string', required: true, source: 'device' },
        { label: '复核数量', type: 'number', required: true, source: 'device' },
      ],
    }],
    rules: [{ name: '条码不匹配', kind: 'validation', condition: '扫描条码与订单不一致', action: '阻断并记录差异', exception: '转异常处理' }],
  },
  { op: 'upsert-node', id: 'risk', name: '是否异常订单', kind: 'decision', platform: 'pda', position: 'pos-warehouse', description: '按金额与库存判断是否走异常分支。' },
  {
    op: 'upsert-node', id: 'ship', name: 'WMS 发货', kind: 'task', platform: 'wms',
    description: 'WMS 生成出库单并回传运单号。',
    documents: [
      {
        name: '出库单', category: 'operation', timing: '生成出库任务时',
        fields: [{ label: '运单号', type: 'string', required: true }, { label: '发货时间', type: 'datetime', required: false }],
      },
      {
        name: '增值税发票', category: 'financial', timing: '发货确认后', code: 'INV-{yyyyMM}',
        fields: [
          { label: '发票号', type: 'string', required: true },
          { label: '金额', type: 'number', required: true },
          { label: '税率', type: 'number', required: true },
          { label: '开票日期', type: 'date', required: true },
        ],
      },
    ],
    rules: [{ name: '回传超时', kind: 'sla', condition: '30 分钟未回传', action: '重试 3 次后转人工', exception: '仓库线下处理' }],
  },
  {
    op: 'upsert-node', id: 'manual', name: '线下异常处理', kind: 'task', platform: 'offline', position: 'pos-warehouse',
    description: '仓库在纸单上登记差异并交财务审批。',
    documents: [{
      name: '异常审批单', category: 'management', timing: '登记差异时',
      fields: [{ label: '差异金额', type: 'number', required: true }, { label: '审批人', type: 'string', required: true }],
    }],
    rules: [{ name: '异常登记', kind: 'approval', condition: '差异金额 > 500 元', action: '财务审批后放行', exception: '审批拒绝则取消订单' }],
  },
  { op: 'upsert-node', id: 'end', name: '订单完成', kind: 'end', platform: 'pc', position: 'pos-finance', description: '订单出库完成，状态回写平台。' },
  { op: 'upsert-flow', from: 'start', to: 'entry' },
  { op: 'upsert-flow', from: 'entry', to: 'lock' },
  { op: 'upsert-flow', from: 'lock', to: 'check' },
  { op: 'upsert-flow', from: 'check', to: 'risk' },
  { op: 'upsert-flow', from: 'risk', to: 'ship', condition: '订单金额 <= 5000 且库存充足' },
  { op: 'upsert-flow', from: 'risk', to: 'manual', isDefault: true, label: '其他情况' },
  { op: 'upsert-flow', from: 'manual', to: 'finance' },
  { op: 'upsert-flow', from: 'ship', to: 'end' },
  { op: 'upsert-node', id: 'finance', name: '财务审批', kind: 'task', platform: 'pc', position: 'pos-finance', form: 'finance-form', description: '审批异常订单。', rules: [{ name: '审批', kind: 'approval', action: '财务审批后放行', exception: '拒绝则取消订单' }] },
  {
    op: 'upsert-document', node: 'finance',
    document: {
      name: '付款凭证', category: 'financial', timing: '审批通过后', code: 'PAY-{yyyyMMdd}-{seq}',
      fields: [{ label: '付款单号', type: 'string', required: true }, { label: '付款金额', type: 'number', required: true }],
    },
  },
  { op: 'upsert-flow', from: 'finance', to: 'end' },
  { op: 'upsert-group', id: 'phase-exec', name: '履约执行', kind: 'phase', nodeIds: ['entry', 'lock', 'check'] },
  { op: 'upsert-group', id: 'phase-exception', name: '异常处理', kind: 'exception', nodeIds: ['manual', 'finance'] },
  {
    op: 'upsert-entity', id: 'customer', name: '客户', tableName: 'customer', description: '下单客户',
    fields: [
      { id: 'customer-id', name: 'id', label: '客户ID', type: 'string', required: true, primaryKey: true, description: '客户唯一标识' },
      { id: 'customer-name', name: 'name', label: '客户名称', type: 'string', required: true, description: '客户姓名或公司名称' },
      { id: 'customer-phone', name: 'phone', label: '联系电话', type: 'string', length: '20', description: '客户联系电话' },
    ],
  },
  {
    op: 'upsert-entity', id: 'order', name: '订单', tableName: 'sales_order', description: '客户订单主表',
    fields: [
      { id: 'order-id', name: 'id', label: '订单ID', type: 'string', required: true, primaryKey: true, description: '订单唯一标识' },
      { id: 'order-no', name: 'order_no', label: '订单号', type: 'string', length: '40', required: true, description: '业务订单号' },
      { id: 'order-customer-id', name: 'customer_id', label: '客户ID', type: 'reference', required: true, foreignKey: true, description: '关联客户' },
      { id: 'order-amount', name: 'amount', label: '订单金额', type: 'decimal', length: '12,2', required: true, description: '订单含税金额' },
    ],
  },
  {
    op: 'upsert-entity', id: 'order-item', name: '订单明细', tableName: 'order_item', description: '订单商品明细',
    fields: [
      { id: 'item-id', name: 'id', label: '明细ID', type: 'string', required: true, primaryKey: true, description: '明细唯一标识' },
      { id: 'item-order-id', name: 'order_id', label: '订单ID', type: 'reference', required: true, foreignKey: true, description: '关联订单' },
      { id: 'item-sku', name: 'sku', label: 'SKU', type: 'string', length: '40', required: true, description: '商品编码' },
      { id: 'item-qty', name: 'quantity', label: '数量', type: 'integer', required: true, description: '购买数量' },
    ],
  },
  { op: 'upsert-relation', id: 'customer-orders', from: 'customer', to: 'order', type: '1:N', fromField: 'customer-id', toField: 'order-customer-id', description: '一个客户有多个订单' },
  { op: 'upsert-relation', id: 'order-items', from: 'order', to: 'order-item', type: '1:N', fromField: 'order-id', toField: 'item-order-id', description: '一个订单包含多条明细' },
]

const model = editModel(undefined, 'order-fulfillment', ops)
const report = evaluate(model)
console.log('coverage', report.coverage, 'closed', report.closed, 'errors', report.stats.errors, 'warnings', report.stats.warnings)
for (const issue of report.issues) {
  if (issue.severity === 'error') console.log('ERROR', issue.message)
}
assert.equal(report.stats.errors, 0, 'sample model should have no errors')
assert.equal(report.closed, true)
assert.equal(report.stats.departments, 3)
assert.equal(report.stats.positions, 3)
assert.equal(report.stats.platforms, 5)
assert.equal(report.stats.roles, 3)
assert.ok(report.stats.rules >= 6)
assert.ok(report.stats.documents >= 6)
assert.ok(report.stats.documentCategories.financial >= 2)
assert.ok(report.stats.documentFields >= 12)
assert.equal(report.stats.entities, 3)
assert.equal(report.stats.entityFields, 11)
assert.equal(report.stats.relations, 2)

const layout = computeLayout(model)
assert.ok(layout.nodes.length === model.nodes.length)
assert.ok(layout.edges.length === model.flows.length)
assert.equal(layout.headerWidth, 190)
assert.ok(layout.lanes.length >= 4)
assert.ok(!layout.lanes.some(lane => lane.key === 'unassigned'))
assert.ok(layout.width > 800 && layout.height > 300)
assert.ok(layout.groups.length === 2)
const salesLane = layout.lanes.find(lane => lane.key === 'position:pos-sales')
assert.ok(salesLane)
assert.equal(salesLane.label, '销售部 / 销售专员 / 销售')
assert.equal(layout.lanes.find(lane => lane.key === 'system')?.label, '系统平台')
const straightEdge = layout.edges.find(edge => edge.from === 'start' && edge.to === 'entry')
assert.ok(straightEdge)
assert.equal(straightEdge.points.length, 2, 'aligned nodes in one lane must connect with one straight segment')
assert.equal(straightEdge.points[0][1], straightEdge.points[1][1])
const branchEdges = layout.edges.filter(edge => edge.from === 'risk')
assert.equal(branchEdges.length, 2)
assert.notDeepEqual(branchEdges[0].points[0], branchEdges[1].points[0], 'gateway branches must leave from distinct positions')
for (const edge of layout.edges) {
  if (!edge.label && !edge.condition && !edge.isDefault) continue
  const [labelX, labelY] = edge.labelAt
  for (const node of layout.nodes) {
    const inside = labelX >= node.x && labelX <= node.x + node.width
      && labelY >= node.y && labelY <= node.y + node.height
    assert.ok(!inside, `label of ${edge.id} must not sit inside node ${node.id}`)
  }
}

const cyclic = editModel(undefined, 'cyclic', [
  { op: 'upsert-role', id: 'r', name: 'R', kind: 'internal' },
  { op: 'upsert-department', id: 'd', name: 'D' },
  { op: 'upsert-position', id: 'p', name: 'P', department: 'd', role: 'r' },
  { op: 'upsert-platform', id: 'pc', name: 'PC', kind: 'pc-browser' },
  { op: 'upsert-node', id: 'start', name: 'S', kind: 'start' },
  { op: 'upsert-node', id: 'a', name: 'A', kind: 'task', platform: 'pc', position: 'p' },
  { op: 'upsert-node', id: 'b', name: 'B', kind: 'task', platform: 'pc', position: 'p' },
  { op: 'upsert-node', id: 'c', name: 'C', kind: 'task', platform: 'pc', position: 'p' },
  { op: 'upsert-node', id: 'd', name: 'D', kind: 'task', platform: 'pc', position: 'p' },
  { op: 'upsert-node', id: 'end', name: 'E', kind: 'end' },
  { op: 'upsert-flow', from: 'start', to: 'a' },
  { op: 'upsert-flow', from: 'a', to: 'b' },
  { op: 'upsert-flow', from: 'b', to: 'c' },
  { op: 'upsert-flow', from: 'c', to: 'b' },
  { op: 'upsert-flow', from: 'c', to: 'd' },
  { op: 'upsert-flow', from: 'd', to: 'end' },
])
const cyclicLayout = computeLayout(cyclic)
const cyclicRanks = new Map(cyclicLayout.nodes.map(node => [node.id, node.rank]))
assert.equal(cyclicRanks.get('start'), 0)
assert.equal(cyclicRanks.get('a'), 1)
assert.equal(cyclicRanks.get('b'), 2)
assert.equal(cyclicRanks.get('c'), 3)
assert.equal(cyclicRanks.get('d'), 4)
assert.equal(cyclicRanks.get('end'), 5)
assert.ok(Math.max(...cyclicRanks.values()) <= cyclic.nodes.length - 1, 'cycles must not inflate ranks')

const inferred = editModel(undefined, 'inferred-owner', [
  { op: 'upsert-role', id: 'r', name: 'R', kind: 'internal' },
  { op: 'upsert-department', id: 'd', name: 'D' },
  { op: 'upsert-position', id: 'p', name: 'P', department: 'd', role: 'r' },
  { op: 'upsert-platform', id: 'pc', name: 'PC', kind: 'pc-browser' },
  { op: 'upsert-node', id: 'start', name: 'S', kind: 'start' },
  { op: 'upsert-node', id: 'a', name: 'A', kind: 'task', platform: 'pc', position: 'p' },
  { op: 'upsert-node', id: 'dec', name: 'D', kind: 'decision' },
  { op: 'upsert-node', id: 'end', name: 'E', kind: 'end' },
  { op: 'upsert-flow', from: 'start', to: 'a' },
  { op: 'upsert-flow', from: 'a', to: 'dec' },
  { op: 'upsert-flow', from: 'dec', to: 'end' },
])
const inferredLayout = computeLayout(inferred)
assert.ok(!inferredLayout.lanes.some(lane => lane.key === 'unassigned'))
for (const node of inferredLayout.nodes) {
  assert.equal(node.position, 'p', `${node.id} should inherit the position`)
  assert.equal(node.platform, 'pc', `${node.id} should inherit the platform`)
}

const xml = toBpmnXml(model, layout)
assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'))
assert.ok(xml.includes('<bpmn:process'))
assert.ok(xml.includes('<bpmn:laneSet'))
assert.ok(xml.includes('<bpmn:exclusiveGateway'))
assert.ok(xml.includes('<bpmn:conditionExpression'))
assert.ok(xml.includes('<bpmn:manualTask'))
assert.ok(xml.includes('<bpmn:serviceTask'))
assert.ok(xml.includes('<bpmn:userTask'))
assert.ok(xml.includes('<bpmndi:BPMNPlane'))
assert.ok(xml.includes('单据['))
assert.ok(xml.includes('字段:'))
assert.ok(xml.includes('部门: 销售部'))
assert.ok(!xml.includes('undefined'))
assert.equal((xml.match(/<bpmn:lane /g) || []).length, layout.lanes.length)
assert.equal((xml.match(/<bpmn:sequenceFlow /g) || []).length, layout.edges.length)

const markdown = toRequirementMarkdown(model, report, layout)
for (const heading of ['参与角色与职责', '部门与职位', '平台', '表单信息', '单据清单', '节点场景业务逻辑处理规则', '条件路由', '闭环校验']) {
  assert.ok(markdown.includes(heading), `missing heading ${heading}`)
}
assert.ok(markdown.includes('SAP ERP'))
assert.ok(markdown.includes('销售部'))
assert.ok(markdown.includes('销售专员'))
assert.ok(markdown.includes('复核单'))
assert.ok(markdown.includes('增值税发票'))
assert.ok(markdown.includes('单据字段'))
assert.ok(markdown.includes('发票号'))
assert.ok(markdown.includes('ER 关系与数据字典'))
assert.ok(markdown.includes('```mermaid'))
assert.ok(markdown.includes('customer_id'))
assert.ok(markdown.includes('-er.svg'))
assert.ok(markdown.includes('-data-dictionary.csv'))
assert.ok(!markdown.includes('undefined'))

const er = toErSvg(model)
assert.ok(er.width > 0 && er.height > 0)
assert.ok(er.svg.startsWith('<svg'))
assert.ok(er.svg.includes('客户'))
assert.ok(er.svg.includes('订单'))
assert.ok(er.svg.includes('1:N'))
assert.ok(er.svg.includes('customer_id'))
const mermaid = toErMermaid(model)
assert.ok(mermaid.startsWith('erDiagram'))
assert.ok(mermaid.includes('customer'))
assert.ok(mermaid.includes('1:N'))
const dictionary = toDataDictionaryCsv(model)
assert.ok(dictionary.startsWith('\ufeff实体,表名,字段名'))
assert.ok(dictionary.includes('sales_order'))
assert.ok(dictionary.includes('customer_id'))

const docx = await toWordDocument(model, report, layout, er)
assert.ok(Buffer.isBuffer(docx))
assert.equal(docx.subarray(0, 2).toString(), 'PK')
const docxEntries = unzip(docx)
for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/settings.xml', 'word/footer1.xml', 'word/header1.xml', 'word/media/diagram.png', 'word/media/diagram.svg', 'word/media/er.png', 'word/media/er.svg', 'word/_rels/document.xml.rels', 'docProps/core.xml', 'docProps/app.xml']) {
  assert.ok(docxEntries.has(name), `missing docx entry ${name}`)
}
const wordDocument = docxEntries.get('word/document.xml').toString('utf8')
assert.ok(wordDocument.includes('TOC \\o'))
assert.ok(wordDocument.includes('<w:tbl>'))
assert.ok(wordDocument.includes('<w:drawing>'))
assert.ok(wordDocument.includes('rId5'))
assert.ok(wordDocument.includes('rId6'))
assert.ok(wordDocument.includes('业务流程总览'))
assert.ok(wordDocument.includes('ER 关系图'))
assert.ok(wordDocument.includes('rId7'))
assert.ok(wordDocument.includes('rId8'))
assert.ok(wordDocument.includes('ER 关系与数据字典'))
assert.ok(wordDocument.includes('sales_order'))
assert.ok(wordDocument.includes('customer_id'))
assert.ok(wordDocument.includes('w:orient="landscape"'))
assert.ok(wordDocument.includes('订单金额 &lt;= 5000 且库存充足'))
assert.ok(wordDocument.includes('其他情况'))
assert.ok(docxEntries.get('word/settings.xml').toString('utf8').includes('w:updateFields'))
assert.ok(docxEntries.get('word/styles.xml').toString('utf8').includes('CoverBand'))
assert.ok(wordDocument.includes('w:pgNumType w:start="1"'))
assert.ok(wordDocument.includes('w:headerReference'))
const wordFooter = docxEntries.get('word/footer1.xml').toString('utf8')
assert.ok(wordFooter.includes('PAGE'))
assert.ok(wordFooter.includes('NUMPAGES'))
assert.equal(docxEntries.get('word/media/diagram.png').subarray(0, 4).toString('hex'), '89504e47')
assert.ok(docxEntries.get('word/media/diagram.svg').toString('utf8').startsWith('<svg'))
assert.equal(docxEntries.get('word/media/er.png').subarray(0, 4).toString('hex'), '89504e47')
assert.ok(docxEntries.get('word/media/er.svg').toString('utf8').startsWith('<svg'))

const dir = await mkdtemp(path.join(os.tmpdir(), 'bpmn-studio-'))
try {
  const files = await writeArtifacts(dir, model, xml, markdown, docx, er.svg, dictionary)
  const restored = await readProcess(dir, model.id)
  assert.equal(restored.name, '订单履约')
  assert.equal(restored.nodes.length, model.nodes.length)
  assert.equal(restored.nodes.find(node => node.id === 'check').documents.length, 1)
  assert.equal(restored.nodes.find(node => node.id === 'check').documents[0].fields.length, 2)
  assert.equal(restored.nodes.find(node => node.id === 'finance').documents[0].name, '付款凭证')
  const listed = await listProcesses(dir)
  assert.deepEqual(listed.map(item => item.id), ['order-fulfillment'])
  assert.ok(files.bpmn.endsWith('order-fulfillment.bpmn'))
  assert.ok(files.docx.endsWith('order-fulfillment.docx'))
  assert.ok(files.er.endsWith('order-fulfillment-er.svg'))
  assert.ok(files.dictionary.endsWith('order-fulfillment-data-dictionary.csv'))
  assert.equal((await readFile(files.docx)).subarray(0, 2).toString(), 'PK')
  assert.ok((await readFile(files.er, 'utf8')).startsWith('<svg'))
  assert.ok((await readFile(files.dictionary, 'utf8')).includes('sales_order'))
} finally {
  await rm(dir, { recursive: true, force: true })
}

const broken = editModel(undefined, 'broken', [
  { op: 'upsert-node', id: 'a', name: 'A', kind: 'start' },
  { op: 'upsert-node', id: 'b', name: 'B', kind: 'task' },
  { op: 'upsert-flow', from: 'a', to: 'b' },
])
const brokenReport = evaluate(broken)
assert.ok(brokenReport.stats.errors > 0)
assert.ok(brokenReport.issues.some(issue => issue.code === 'NO_END'))
assert.ok(brokenReport.issues.some(issue => issue.code === 'NO_PLATFORM'))
assert.equal(brokenReport.closed, false)

const humanMissingPosition = editModel(undefined, 'no-position', [
  { op: 'upsert-platform', id: 'pc', name: 'PC', kind: 'pc-browser' },
  { op: 'upsert-node', id: 's', name: 'S', kind: 'start' },
  { op: 'upsert-node', id: 't', name: 'T', kind: 'task', platform: 'pc' },
  { op: 'upsert-node', id: 'e', name: 'E', kind: 'end' },
  { op: 'upsert-flow', from: 's', to: 't' },
  { op: 'upsert-flow', from: 't', to: 'e' },
])
assert.ok(evaluate(humanMissingPosition).issues.some(issue => issue.code === 'NO_POSITION'))

assert.throws(() => applyOps(model, [{ op: 'upsert-node', id: 'x' }]), /ops\[0\]\.name/)
assert.throws(() => applyOps(model, [{ op: 'nope' }]), /unsupported operation/)
assert.throws(() => applyOps(model, [{ op: 'remove', entity: 'node', id: 'missing' }]), /does not exist/)
assert.throws(() => applyOps(model, [{ op: 'upsert-form', id: 'f1', name: 'F', fields: [{ label: 'x' }] }]), /type/)
assert.throws(() => applyOps(model, [{ op: 'upsert-position', name: 'P', role: 'sales' }]), /department/)

const merged = editModel(model, 'order-fulfillment', [{ op: 'upsert-node', id: 'entry', name: '销售录单', sla: '1 小时' }])
assert.equal(merged.nodes.find(node => node.id === 'entry').description, '核对订单信息并提交。')
assert.equal(merged.nodes.find(node => node.id === 'entry').sla, '1 小时')
assert.equal(merged.nodes.find(node => node.id === 'entry').platform, 'pc')
assert.equal(merged.nodes.find(node => node.id === 'entry').position, 'pos-sales')
assert.equal(merged.nodes.find(node => node.id === 'entry').documents.length, 1)

const phoneModel = editModel(undefined, 'phone-check', [
  { op: 'upsert-platform', id: 'ph', name: '电话', kind: 'phone' },
])
assert.equal(phoneModel.platforms[0].kind, 'phone')

const withDocument = editModel(merged, 'order-fulfillment', [{
  op: 'upsert-document',
  node: 'entry',
  document: { name: '订单变更单', category: 'management', timing: '变更确认时' },
}])
const entryDocuments = withDocument.nodes.find(node => node.id === 'entry').documents
assert.equal(entryDocuments.length, 2)
const addedDocument = entryDocuments.find(document => document.name === '订单变更单')
assert.ok(addedDocument.id)
const withoutDocument = editModel(withDocument, 'order-fulfillment', [{
  op: 'remove', entity: 'document', node: 'entry', id: addedDocument.id,
}])
assert.equal(withoutDocument.nodes.find(node => node.id === 'entry').documents.length, 1)
const entryDocumentId = withoutDocument.nodes.find(node => node.id === 'entry').documents[0].id
const withField = editModel(withoutDocument, 'order-fulfillment', [{
  op: 'upsert-document-field',
  node: 'entry',
  document: entryDocumentId,
  field: { label: '客户签收人', type: 'string', required: true },
}])
const entryFields = withField.nodes.find(node => node.id === 'entry').documents[0].fields
assert.equal(entryFields.length, 3)
const addedField = entryFields.find(field => field.label === '客户签收人')
assert.ok(addedField.id)
const withoutField = editModel(withField, 'order-fulfillment', [{
  op: 'remove', entity: 'document-field', node: 'entry', document: entryDocumentId, id: addedField.id,
}])
assert.equal(withoutField.nodes.find(node => node.id === 'entry').documents[0].fields.length, 2)
assert.throws(() => applyOps(withDocument, [{ op: 'upsert-document', node: 'missing', document: { name: 'X', category: 'management' } }]), /does not exist/)
assert.throws(() => applyOps(withDocument, [{ op: 'upsert-document', node: 'entry', document: { name: 'X', category: 'bad' } }]), /category/)
assert.throws(() => applyOps(withDocument, [{ op: 'upsert-document-field', node: 'entry', document: 'missing', field: { label: 'X', type: 'string' } }]), /does not exist/)

const uncategorized = editModel(undefined, 'doc-category', [
  { op: 'upsert-role', id: 'r', name: 'R', kind: 'internal' },
  { op: 'upsert-department', id: 'd', name: 'D' },
  { op: 'upsert-position', id: 'p', name: 'P', department: 'd', role: 'r' },
  { op: 'upsert-platform', id: 'pc', name: 'PC', kind: 'pc-browser' },
  { op: 'upsert-node', id: 's', name: 'S', kind: 'start' },
  { op: 'upsert-node', id: 't', name: 'T', kind: 'task', platform: 'pc', position: 'p', documents: [{ name: '未分类单据' }] },
  { op: 'upsert-node', id: 'e', name: 'E', kind: 'end' },
  { op: 'upsert-flow', from: 's', to: 't' },
  { op: 'upsert-flow', from: 't', to: 'e' },
])
assert.ok(evaluate(uncategorized).issues.some(issue => issue.code === 'DOCUMENT_CATEGORY'))

const erOps = editModel(undefined, 'er-ops', [
  { op: 'upsert-entity', id: 'a', name: 'A', tableName: 'a', fields: [{ id: 'a-id', name: 'id', type: 'string', primaryKey: true, description: '主键' }] },
  { op: 'upsert-entity', id: 'b', name: 'B', tableName: 'b', fields: [{ id: 'b-id', name: 'id', type: 'string', primaryKey: true, description: '主键' }, { id: 'b-a', name: 'a_id', type: 'reference', foreignKey: true, description: '外键' }] },
  { op: 'upsert-entity-field', entity: 'a', field: { id: 'a-name', name: 'name', type: 'string', description: '名称' } },
  { op: 'upsert-entity-field', entity: 'a', field: { name: 'name', label: '名称', type: 'string', description: '名称' } },
  { op: 'upsert-relation', id: 'a-b', from: 'a', to: 'b', type: '1:N', fromField: 'a-id', toField: 'b-a', description: '一对多' },
])
assert.equal(erOps.entities.length, 2)
assert.equal(erOps.entities.find(entity => entity.id === 'a').fields.length, 2, 'upsert-entity-field by name must update, not duplicate')
assert.equal(erOps.relations[0].id, 'a-b')
assert.equal(erOps.relations[0].type, '1:N')
assert.throws(() => applyOps(erOps, [{ op: 'upsert-relation', from: 'a', to: 'b', type: 'bad' }]), /relation type/)
const erFieldRemoved = editModel(structuredClone(erOps), 'er-ops', [{ op: 'remove', entity: 'entity-field', owner: 'b', id: 'b-a' }])
assert.equal(erFieldRemoved.relations[0].toField, undefined)
const erEntityRemoved = editModel(structuredClone(erOps), 'er-ops', [{ op: 'remove', entity: 'entity', id: 'a' }])
assert.equal(erEntityRemoved.entities.length, 1)
assert.equal(erEntityRemoved.relations.length, 0)

const legacy = {
  schemaVersion: 1,
  id: 'legacy',
  name: '旧流程',
  systems: [{ id: 'erp', name: 'ERP', kind: 'third-party', integration: 'api' }],
  channels: [{ id: 'pc', name: 'PC', kind: 'pc-browser' }],
  roles: [{ id: 'clerk', name: '文员', kind: 'internal', duties: '录入' }],
  nodes: [
    { id: 's', name: '开始', kind: 'start', executor: 'none', description: 'start' },
    { id: 't', name: '处理', kind: 'task', executor: 'human', role: 'clerk', channel: 'pc', description: 'handle' },
    { id: 'e', name: '结束', kind: 'end', executor: 'none', description: 'end' },
  ],
  flows: [
    { id: 'f1', from: 's', to: 't' },
    { id: 'f2', from: 't', to: 'e' },
  ],
  forms: [],
  triggers: [],
  groups: [],
  counters: {},
  description: 'legacy',
  goal: 'legacy',
}
const migrated = normalizeModel(legacy)
assert.equal(migrated.schemaVersion, 3)
assert.equal(migrated.platforms.length, 2)
assert.ok(migrated.platforms.some(platform => platform.id === 'erp' && platform.kind === 'third-party'))
assert.ok(migrated.platforms.some(platform => platform.id === 'pc' && platform.kind === 'pc-browser'))
assert.equal(migrated.departments.length, 1)
assert.equal(migrated.positions.length, 1)
assert.equal(migrated.positions[0].role, 'clerk')
const migratedTask = migrated.nodes.find(node => node.id === 't')
assert.equal(migratedTask.platform, 'pc')
assert.equal(migratedTask.position, migrated.positions[0].id)
assert.equal(migratedTask.executor, undefined)
assert.equal(evaluate(migrated).stats.errors, 0)

console.log('smoke ok')

if (process.env.BPMN_SAMPLE_DIR) {
  const sampleFiles = await writeArtifacts(process.env.BPMN_SAMPLE_DIR, model, xml, markdown, docx, er.svg, dictionary)
  console.log('sample written:', sampleFiles)
}
