window.__ModuleLoader__.load({
  id: '@local/bpmn-studio',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'bpmnStudio'
    const PANEL_ID = 'bpmn-studio'

    const EN = {
      panel: 'BPMN studio',
      title: 'BPMN studio',
      subtitle: 'One diagram per business scenario: departments, positions, roles, and platforms collaborating with forms, routing, and node rules.',
      refresh: 'Refresh',
      fullscreen: 'Fullscreen',
      exitFullscreen: 'Exit fullscreen',
      downloadBpmn: 'BPMN XML',
      downloadDoc: 'Requirement doc',
      downloadWord: 'Word doc',
      er: 'ER & dictionary',
      erDiagram: 'ER diagram',
      dataDictionary: 'Data dictionary',
      noEr: 'No ER model yet. Ask the agent to analyze the forms, documents, and business objects and generate entities, fields, and relationships.',
      downloadEr: 'ER diagram (SVG)',
      downloadDictionary: 'Data dictionary (CSV)',
      relations: 'Relationships',
      noRelations: 'No relationships defined yet.',
      entity: 'Entity',
      tableName: 'Table',
      fieldName: 'Field',
      fieldLabel: 'Label',
      fieldType: 'Type',
      fieldLength: 'Length',
      fieldKey: 'Key',
      defaultValue: 'Default',
      fromEntity: 'From',
      toEntity: 'To',
      relationType: 'Cardinality',
      fromField: 'From field',
      toField: 'To field',
      fieldDescription: 'Description',
      running: 'Loading model…',
      error: 'The BPMN state route did not answer. Rebuild or re-enable the bundle, then refresh.',
      emptyTitle: 'No process model yet',
      emptyBody: 'Ask the agent to organize a business process. It creates the model with the BPMN tools and this panel follows it automatically.',
      emptyExample: 'Example: “帮我梳理订单履约流程：销售在 PC 录单，仓库用 PDA 复核，ERP 自动锁库，异常走线下处理。”',
      coverage: 'coverage',
      closed: 'Closed loop',
      open: 'Open gaps',
      nodes: 'nodes',
      flows: 'flows',
      processes: 'Process',
      updated: 'Updated',
      diagram: 'Flow',
      gaps: 'Gaps',
      nodeDetail: 'Node detail',
      selectNode: 'Click a node in the diagram to inspect its department, position, role, platform, form, and business rules.',
      scenarios: 'Scenarios',
      scenariosHint: 'Each business scenario keeps its own diagram. Ask the agent in the conversation to add another scenario.',
      role: 'Role',
      department: 'Department',
      position: 'Position',
      platform: 'Platform',
      form: 'Form',
      sla: 'SLA',
      kind: 'Kind',
      rules: 'Business rules',
      fields: 'Form fields',
      required: 'required',
      noRules: 'No node rules recorded yet.',
      noDescription: 'No description yet.',
      noFields: 'No fields yet.',
      condition: 'Condition',
      defaultBranch: 'default branch',
      noIssues: 'No open findings. The model is a closed loop.',
      errors: 'errors',
      warnings: 'warnings',
      infos: 'infos',
      next: 'Next questions',
      files: 'Files',
      goal: 'Goal',
      triggers: 'Triggers',
      zoomIn: 'Zoom in',
      zoomOut: 'Zoom out',
      loading: 'Loading…',
      close: 'Close',
      roles: 'Roles',
      departments: 'Departments',
      positions: 'Positions',
      platforms: 'Platforms',
      forms: 'Forms',
      groups: 'Groups',
      documents: 'Documents',
      noDocuments: 'No documents recorded yet.',
      generatedAt: 'Produced at',
      documentManagement: 'Management',
      documentOperation: 'Operation',
      documentFinancial: 'Financial',
      documentOther: 'Other',
      legend: 'Legend',
      platformThirdParty: 'Third-party system',
      platformInternal: 'Internal system',
      platformOffline: 'Offline',
      platformPcBrowser: 'PC browser',
      platformMobile: 'Mobile',
      platformPda: 'Industrial PDA',
      platformPhone: 'Phone',
      platformKiosk: 'Kiosk',
      platformWechat: 'WeChat',
      platformApi: 'API',
      platformOther: 'Other platform',
      unassigned: 'Unassigned',
      in: 'in',
      out: 'out',
    }

    const ZH = {
      panel: 'BPMN 流程',
      title: 'BPMN 流程建模',
      subtitle: '每个业务场景一张流程图：部门、职位、角色在不同平台上协作，含表单、条件路由与节点业务规则。',
      refresh: '刷新',
      fullscreen: '全屏',
      exitFullscreen: '退出全屏',
      downloadBpmn: 'BPMN XML',
      downloadDoc: '需求文档',
      downloadWord: 'Word 文档',
      er: 'ER 与数据字典',
      erDiagram: 'ER 关系图',
      dataDictionary: '数据字典',
      noEr: '尚未生成 ER 模型。请在对话中让模型分析表单、单据和业务对象，生成实体、字段和关系。',
      downloadEr: 'ER 图（SVG）',
      downloadDictionary: '数据字典（CSV）',
      relations: '实体关系',
      noRelations: '还没有定义实体关系。',
      entity: '实体',
      tableName: '表名',
      fieldName: '字段名',
      fieldLabel: '中文名',
      fieldType: '类型',
      fieldLength: '长度',
      fieldKey: '键',
      defaultValue: '默认值',
      fromEntity: '起点实体',
      toEntity: '终点实体',
      relationType: '关系',
      fromField: '起点字段',
      toField: '终点字段',
      fieldDescription: '说明',
      running: '正在读取模型…',
      error: '无法读取 BPMN 状态。请确认插件已启用，然后刷新页面。',
      emptyTitle: '还没有流程模型',
      emptyBody: '在对话中让模型梳理一个业务流程，它会用 BPMN 工具创建模型，这个面板会自动同步。',
      emptyExample: '例如：“帮我梳理订单履约流程：销售在 PC 录单，仓库用 PDA 复核，ERP 自动锁库，异常走线下处理。”',
      coverage: '完成度',
      closed: '已闭环',
      open: '未闭环',
      nodes: '个节点',
      flows: '条连线',
      processes: '流程',
      updated: '更新于',
      diagram: '流程图',
      gaps: '缺口',
      nodeDetail: '节点详情',
      selectNode: '点击流程图中的节点，查看部门、职位、角色、平台、表单与业务规则。',
      scenarios: '业务场景',
      scenariosHint: '每个场景一张流程图。需要新增场景时，在对话中说明即可。',
      role: '责任角色',
      department: '部门',
      position: '职位',
      platform: '平台',
      form: '关联表单',
      sla: '时限',
      kind: '类型',
      rules: '业务逻辑处理规则',
      fields: '表单字段',
      required: '必填',
      noRules: '还没有登记节点规则。',
      noDescription: '还没有业务说明。',
      noFields: '还没有字段。',
      condition: '条件',
      defaultBranch: '默认分支',
      noIssues: '没有待补齐项，流程已形成闭环。',
      errors: '必须补齐',
      warnings: '建议补齐',
      infos: '可补充',
      next: '待确认问题',
      files: '文件',
      goal: '业务目标',
      triggers: '触发方式',
      zoomIn: '放大',
      zoomOut: '缩小',
      loading: '读取中',
      close: '关闭',
      roles: '角色',
      departments: '部门',
      positions: '职位',
      platforms: '平台',
      forms: '表单',
      groups: '分组',
      documents: '单据',
      noDocuments: '还没有登记单据。',
      generatedAt: '生成时机',
      documentManagement: '管理单据',
      documentOperation: '作业单据',
      documentFinancial: '财务单据',
      documentOther: '其他',
      legend: '图例',
      platformThirdParty: '第三方系统',
      platformInternal: '内部系统',
      platformOffline: '线下',
      platformPcBrowser: 'PC 浏览器',
      platformMobile: '手机移动端',
      platformPda: '工业 PDA',
      platformPhone: '电话',
      platformKiosk: '自助终端',
      platformWechat: '微信',
      platformApi: 'API',
      platformOther: '其他平台',
      unassigned: '未分配',
      in: '流入',
      out: '流出',
    }

    const PLATFORM_KIND_KEYS = {
      'third-party': 'platformThirdParty',
      'internal-system': 'platformInternal',
      offline: 'platformOffline',
      'pc-browser': 'platformPcBrowser',
      mobile: 'platformMobile',
      pda: 'platformPda',
      phone: 'platformPhone',
      kiosk: 'platformKiosk',
      wechat: 'platformWechat',
      api: 'platformApi',
      other: 'platformOther',
    }
    const PLATFORM_PALETTE = [
      '#2f7ae5', '#0f9d76', '#c07a1a', '#c2410c', '#7c5cf0', '#0e7490',
      '#be185d', '#4d7c0f', '#6d28d9', '#b45309', '#0369a1', '#475569',
    ]
    const NO_PLATFORM_COLOR = 'var(--dsw-alias-border-l2)'
    function platformColorMap(platforms) {
      const colors = new Map()
      for (let index = 0; index < platforms.length; index += 1) {
        colors.set(platforms[index].id, PLATFORM_PALETTE[index % PLATFORM_PALETTE.length])
      }
      return colors
    }
    const SEVERITY_COLORS = {
      error: 'var(--dsw-alias-state-error-primary)',
      warning: 'var(--dsw-alias-state-warn-primary)',
      info: 'var(--dsw-alias-label-tertiary)',
    }
    const DOCUMENT_KEYS = {
      management: 'documentManagement',
      operation: 'documentOperation',
      financial: 'documentFinancial',
      other: 'documentOther',
    }
    const DOCUMENT_COLORS = {
      management: 'var(--dsw-alias-label-secondary)',
      operation: 'var(--dsw-alias-brand-primary)',
      financial: 'var(--dsw-alias-state-warn-primary)',
      other: 'var(--dsw-alias-label-tertiary)',
    }

    function clip(value, max) {
      const text = String(value ?? '')
      return text.length <= max ? text : text.slice(0, max - 1) + '…'
    }

    function wrapLabel(value, maxChars) {
      const text = String(value ?? '')
      if ([...text].length <= maxChars) return [text]
      const lines = []
      let current = ''
      for (const ch of text) {
        current += ch
        const length = [...current].length
        const punctuation = '，、；;。,.）)'.includes(ch)
        if (length >= maxChars || (punctuation && length >= Math.ceil(maxChars / 2))) {
          lines.push(current)
          current = ''
        }
      }
      if (current !== '') lines.push(current)
      return lines.length > 0 ? lines : ['']
    }

    function useBpmnState(reloadKey, processId, cwd) {
      const [state, setState] = React.useState(null)
      const [error, setError] = React.useState('')
      React.useEffect(() => {
        let alive = true
        let timer
        const load = async () => {
          try {
            const params = []
            if (processId) params.push(`id=${encodeURIComponent(processId)}`)
            if (cwd) params.push(`cwd=${encodeURIComponent(cwd)}`)
            const query = params.length > 0 ? `?${params.join('&')}` : ''
            const response = await fetch('/bpmn-studio/state' + query, { cache: 'no-store', headers: { accept: 'application/json' } })
            if (!response.ok) throw new Error('HTTP ' + response.status)
            const data = await response.json()
            if (!alive) return
            setState(data)
            setError('')
          } catch (failure) {
            if (!alive) return
            setError(String((failure && failure.message) || failure))
          }
          if (alive) timer = setTimeout(load, 2500)
        }
        load()
        return () => {
          alive = false
          if (timer) clearTimeout(timer)
        }
      }, [reloadKey, processId, cwd])
      return { state, error }
    }

    function useWide() {
      const [wide, setWide] = React.useState(() => (typeof window === 'undefined' ? true : window.innerWidth >= 900))
      React.useEffect(() => {
        const update = () => setWide(window.innerWidth >= 900)
        window.addEventListener('resize', update)
        return () => window.removeEventListener('resize', update)
      }, [])
      return wide
    }

    function badgeStyles(color, filled) {
      return {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        height: 20,
        padding: '0 7px',
        borderRadius: 999,
        border: `1px solid ${color}`,
        background: filled ? color : 'transparent',
        color: filled ? 'var(--dsw-alias-bg-base)' : 'var(--dsw-alias-label-primary)',
        fontSize: 11,
        lineHeight: 1,
        whiteSpace: 'nowrap',
      }
    }

    function Badge({ color, children, filled }) {
      return h('span', { style: badgeStyles(color, filled) }, children)
    }

    function ToolbarButton({ label, onClick, title }) {
      return h('button', {
        type: 'button',
        title: title || label,
        onClick,
        style: {
          height: 28,
          padding: '0 10px',
          borderRadius: 7,
          border: '1px solid var(--dsw-alias-border-l2)',
          background: 'transparent',
          color: 'var(--dsw-alias-label-primary)',
          fontSize: 12,
          cursor: 'pointer',
        },
      }, label)
    }

    function PanelIcon({ size }) {
      return h('svg', {
        viewBox: '0 0 36 36',
        width: size || 20,
        height: size || 20,
        'aria-hidden': true,
        style: { display: 'block', overflow: 'visible' },
      },
      h('rect', { x: 5, y: 5, width: 26, height: 26, rx: 4, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, opacity: 0.9 }),
      h('path', { d: 'M5 18 H31', stroke: 'currentColor', strokeWidth: 1.1, opacity: 0.55 }),
      h('circle', { cx: 10.5, cy: 11.5, r: 2, fill: 'currentColor' }),
      h('rect', { x: 15.5, y: 8.8, width: 6, height: 5.2, rx: 1.1, fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 }),
      h('path', { d: 'M27 8.6 L30.2 11.5 L27 14.4 L23.8 11.5 Z', fill: 'currentColor', opacity: 0.75 }),
      h('path', { d: 'M27 14.8 V26 H14', fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }),
      h('circle', { cx: 10.4, cy: 26, r: 2.4, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7 }))
    }

    function LaneLabel({ lane, width }) {
      return h('g', null,
        h('rect', {
          x: 0,
          y: lane.y,
          width,
          height: lane.height,
          fill: 'var(--dsw-alias-bg-layer-1)',
          fillOpacity: 0.55,
          stroke: 'var(--dsw-alias-border-l2)',
          strokeWidth: 2,
        }),
        h('text', {
          x: 12,
          y: lane.y + 20,
          fill: lane.kind === 'unassigned' ? 'var(--dsw-alias-label-tertiary)' : 'var(--dsw-alias-label-secondary)',
          fontSize: 10,
          fontWeight: 500,
        }, clip(lane.label, 20)),
        h('text', { x: 12, y: lane.y + 34, fill: 'var(--dsw-alias-label-tertiary)', fontSize: 9 }, lane.kind === 'system' ? 'SYSTEM' : lane.kind === 'position' ? 'DEPT / POS / ROLE' : ''))
    }

    function NodeShape({ node, model, selected, onSelect, t, platformColors }) {
      const platformLabel = t(PLATFORM_KIND_KEYS[node.platformKind] || 'platformOther')
      const detail = [node.platformName || platformLabel, node.positionName || node.roleName].filter(Boolean).join(' · ')
      const color = platformColors.get(node.platform) || NO_PLATFORM_COLOR
      const stroke = selected ? 'var(--dsw-alias-brand-primary)' : color
      const strokeWidth = selected ? 2.4 : 1.4
      const common = { onClick: () => onSelect(node.id), style: { cursor: 'pointer' } }
      if (node.kind === 'start' || node.kind === 'end') {
        return h('g', common,
          h('circle', {
            cx: node.x + node.width / 2,
            cy: node.y + node.height / 2,
            r: node.width / 2 - 1,
            fill: 'var(--dsw-alias-bg-layer-2)',
            stroke: node.kind === 'start' ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-error-primary)',
            strokeWidth,
          }),
          node.kind === 'end' ? h('circle', {
            cx: node.x + node.width / 2,
            cy: node.y + node.height / 2,
            r: node.width / 2 - 5,
            fill: 'none',
            stroke: 'var(--dsw-alias-state-error-primary)',
            strokeWidth: 1.2,
          }) : null,
          h('text', {
            x: node.x + node.width + 8,
            y: node.y + node.height / 2 + 4,
            fill: 'var(--dsw-alias-label-secondary)',
            fontSize: 11,
          }, clip(node.name, 10)))
      }
      if (node.kind === 'decision' || node.kind === 'parallel') {
        const cx = node.x + node.width / 2
        const cy = node.y + node.height / 2
        const half = node.width / 2 - 1
        return h('g', common,
          h('path', {
            d: `M${cx} ${cy - half} L${cx + half} ${cy} L${cx} ${cy + half} L${cx - half} ${cy} Z`,
            fill: 'var(--dsw-alias-bg-layer-2)',
            stroke: node.kind === 'parallel' ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-state-warn-primary)',
            strokeWidth,
          }),
          node.kind === 'parallel' ? h('path', {
            d: `M${cx - 6} ${cy} H${cx + 6} M${cx} ${cy - 6} V${cy + 6}`,
            stroke: 'var(--dsw-alias-brand-primary)',
            strokeWidth: 1.6,
          }) : null,
          h('text', {
            x: cx,
            y: cy + half + 14,
            textAnchor: 'middle',
            fill: 'var(--dsw-alias-label-secondary)',
            fontSize: 10,
          }, clip(node.name, 14)))
      }
      return h('g', common,
        h('rect', {
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
          rx: 7,
          fill: 'var(--dsw-alias-bg-layer-2)',
          stroke,
          strokeWidth,
          strokeDasharray: node.platformKind === 'offline' ? '5 3' : undefined,
        }),
        h('rect', { x: node.x, y: node.y + 6, width: 4, height: node.height - 12, rx: 2, fill: color }),
        h('text', {
          x: node.x + 13,
          y: node.y + 21,
          fill: 'var(--dsw-alias-label-primary)',
          fontSize: 12,
          fontWeight: 500,
        }, clip(node.name, 13)),
        h('text', {
          x: node.x + 13,
          y: node.y + 37,
          fill: 'var(--dsw-alias-label-tertiary)',
          fontSize: 10,
        }, clip(detail || platformLabel, 20)),
        node.docCount > 0 && node.width > 80 ? h('g', null,
          h('circle', { cx: node.x + node.width - 29, cy: node.y + 11, r: 7, fill: 'var(--dsw-alias-state-warn-primary)' }),
          h('text', {
            x: node.x + node.width - 29,
            y: node.y + 14.5,
            textAnchor: 'middle',
            fill: 'var(--dsw-alias-bg-base)',
            fontSize: 9,
            fontWeight: 600,
          }, String(node.docCount))) : null,
        node.ruleCount > 0 ? h('g', null,
          h('circle', { cx: node.x + node.width - 11, cy: node.y + 11, r: 7, fill: 'var(--dsw-alias-brand-primary)' }),
          h('text', {
            x: node.x + node.width - 11,
            y: node.y + 14.5,
            textAnchor: 'middle',
            fill: 'var(--dsw-alias-bg-base)',
            fontSize: 9,
            fontWeight: 600,
          }, String(node.ruleCount))) : null)
    }

    function Diagram({ active, selectedId, onSelect, t, zoom, offsetX = 0 }) {
      const layout = active.layout
      const model = active.model
      const platformColors = platformColorMap(model.platforms || [])
      const contentWidth = layout.width - offsetX
      const width = Math.round(contentWidth * zoom)
      const height = Math.round(layout.height * zoom)
      return h('svg', {
        width,
        height,
        viewBox: `${offsetX} 0 ${contentWidth} ${layout.height}`,
        role: 'img',
        'aria-label': `${active.name} BPMN diagram`,
        style: { display: 'block', background: 'var(--dsw-alias-bg-base)' },
      },
      h('defs', null,
        h('marker', {
          id: 'bpmn-studio-arrow',
          viewBox: '0 0 10 10',
          refX: 8,
          refY: 5,
          markerWidth: 7,
          markerHeight: 7,
          orient: 'auto-start-reverse',
        }, h('path', { d: 'M0 0 L10 5 L0 10 z', fill: 'var(--dsw-alias-label-tertiary)' }))),
      (layout.lanes || []).map(lane => h(LaneLabel, { key: 'lane-' + lane.key, lane, width: layout.width })),
      (layout.groups || []).map(group => h('g', { key: 'group-' + group.id },
        h('rect', {
          x: group.x,
          y: group.y,
          width: group.width,
          height: group.height,
          rx: 12,
          fill: group.kind === 'exception' ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-brand-primary)',
          fillOpacity: 0.06,
          stroke: group.kind === 'exception' ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-brand-primary)',
          strokeOpacity: 0.4,
          strokeDasharray: '6 4',
        }),
        h('text', { x: group.x + 12, y: group.y - 6, fill: 'var(--dsw-alias-label-secondary)', fontSize: 10 }, group.name))),
      (layout.edges || []).map(edge => {
        const conditionText = edge.condition || edge.label || ''
        const displayText = edge.isDefault
          ? (conditionText !== '' ? `${conditionText} · ${t('defaultBranch')}` : t('defaultBranch'))
          : conditionText
        const lines = displayText === '' ? [] : wrapLabel(displayText, 12)
        const lineHeight = 11
        const startY = edge.labelAt[1] - 8 - (lines.length - 1) * lineHeight
        return h('g', { key: 'edge-' + edge.id },
          h('polyline', {
            points: edge.points.map(point => point.join(',')).join(' '),
            fill: 'none',
            stroke: 'var(--dsw-alias-label-tertiary)',
            strokeWidth: 1.2,
            markerEnd: 'url(#bpmn-studio-arrow)',
          }),
          lines.length > 0
            ? h('text', {
              x: edge.labelAt[0] + 4,
              y: startY,
              fill: edge.isDefault ? 'var(--dsw-alias-label-tertiary)' : 'var(--dsw-alias-state-warn-primary)',
              stroke: 'var(--dsw-alias-bg-base)',
              strokeWidth: 3,
              strokeLinejoin: 'round',
              paintOrder: 'stroke',
              fontSize: 9,
            }, lines.map((line, index) => h('tspan', {
              key: index,
              x: edge.labelAt[0] + 4,
              dy: index === 0 ? 0 : lineHeight,
            }, line)))
            : null)
      }),
      (layout.nodes || []).map(node => h(NodeShape, {
        key: node.id,
        node,
        model,
        selected: node.id === selectedId,
        onSelect,
        t,
        platformColors,
      })))
    }

    function DiagramViewport({ active, selectedId, onSelect, t, zoom }) {
      const layout = active.layout
      const headerWidth = layout.headerWidth || 190
      const scaledHeaderWidth = Math.round(headerWidth * zoom)
      const scaledHeight = Math.round(layout.height * zoom)
      return h('div', {
        style: {
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          overflow: 'auto',
          background: 'var(--dsw-alias-bg-base)',
        },
      },
      h('div', {
        style: {
          display: 'flex',
          alignItems: 'flex-start',
          width: Math.round(layout.width * zoom),
          height: scaledHeight,
        },
      },
      h('div', {
        style: {
          position: 'sticky',
          left: 0,
          zIndex: 2,
          flex: 'none',
          width: scaledHeaderWidth,
          height: scaledHeight,
          background: 'var(--dsw-alias-bg-base)',
        },
      },
      h('svg', {
        width: scaledHeaderWidth,
        height: scaledHeight,
        viewBox: `0 0 ${headerWidth} ${layout.height}`,
        style: { display: 'block' },
      }, (layout.lanes || []).map(lane => h(LaneLabel, { key: 'lane-header-' + lane.key, lane, width: headerWidth })))),
      h('div', {
        style: {
          flex: 'none',
          width: Math.round((layout.width - headerWidth) * zoom),
          height: scaledHeight,
        },
      },
      h(Diagram, { active, selectedId, onSelect, t, zoom, offsetX: headerWidth }))))
    }

    function SeverityDot({ severity }) {
      return h('span', {
        'aria-hidden': true,
        style: {
          display: 'inline-block',
          width: 6,
          height: 6,
          borderRadius: 999,
          marginTop: 6,
          flex: 'none',
          background: SEVERITY_COLORS[severity] || 'var(--dsw-alias-label-tertiary)',
        },
      })
    }

    function RailSection({ title, children }) {
      return h('section', { style: { marginBottom: 18 } },
        h('h4', {
          style: {
            margin: '0 0 8px',
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
            color: 'var(--dsw-alias-label-tertiary)',
          },
        }, title),
        children)
    }

    function DefinitionRow({ label, value }) {
      if (!value) return null
      return h('div', { style: { display: 'flex', gap: 8, padding: '3px 0', fontSize: 12, lineHeight: '18px' } },
        h('span', { style: { flex: '0 0 62px', color: 'var(--dsw-alias-label-tertiary)' } }, label),
        h('span', { style: { minWidth: 0, color: 'var(--dsw-alias-label-primary)', overflowWrap: 'anywhere' } }, value))
    }

    function NodeDetail({ active, nodeId, onClose, t }) {
      const model = active.model
      const node = (model.nodes || []).find(entry => entry.id === nodeId)
      if (!node) return null
      const platform = (model.platforms || []).find(entry => entry.id === node.platform)
      const platformColors = platformColorMap(model.platforms || [])
      const position = (model.positions || []).find(entry => entry.id === node.position)
      const department = position === undefined ? undefined : (model.departments || []).find(entry => entry.id === position.department)
      const role = position === undefined ? undefined : (model.roles || []).find(entry => entry.id === position.role)
      const form = (model.forms || []).find(entry => entry.id === node.form)
      const incoming = (model.flows || []).filter(flow => flow.to === node.id)
      const outgoing = (model.flows || []).filter(flow => flow.from === node.id)
      return h('div', null,
        h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 10 } },
          h('div', { style: { flex: 1, minWidth: 0 } },
            h('div', { style: { fontSize: 14, fontWeight: 600, lineHeight: '20px', overflowWrap: 'anywhere' } }, node.name),
            h('div', { style: { marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 4 } },
              h(Badge, { color: platformColors.get(node.platform) || NO_PLATFORM_COLOR }, t(PLATFORM_KIND_KEYS[platform?.kind] || 'platformOther')),
              h(Badge, { color: 'var(--dsw-alias-label-secondary)' }, t('kind') + ': ' + node.kind))),
          h(ToolbarButton, { label: '×', title: t('close'), onClick: onClose })),
        h('p', { style: { margin: '0 0 12px', fontSize: 12, lineHeight: '19px', color: node.description ? 'var(--dsw-alias-label-secondary)' : 'var(--dsw-alias-label-tertiary)' } },
          node.description || t('noDescription')),
        h(RailSection, { title: t('department') + ' / ' + t('position') + ' / ' + t('role') + ' / ' + t('platform') },
          h(DefinitionRow, { label: t('department'), value: department ? department.name : '' }),
          h(DefinitionRow, { label: t('position'), value: position ? position.name : '' }),
          h(DefinitionRow, { label: t('role'), value: role ? `${role.name}（${role.kind}）` : '' }),
          h(DefinitionRow, { label: t('platform'), value: platform ? `${platform.name}（${t(PLATFORM_KIND_KEYS[platform.kind] || 'platformOther')}${platform.integration ? ` · ${platform.integration}` : ''}）` : '' }),
          h(DefinitionRow, { label: t('form'), value: form ? form.name : '' }),
          h(DefinitionRow, { label: t('sla'), value: node.sla || '' })),
        form ? h(RailSection, { title: t('fields') + ` (${(form.fields || []).length})` },
          (form.fields || []).length === 0
            ? h('p', { style: { margin: 0, fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } }, t('noFields'))
            : h('div', null, (form.fields || []).map(field => h('div', {
              key: field.id || field.label,
              style: { display: 'flex', gap: 6, alignItems: 'baseline', padding: '3px 0', fontSize: 12, lineHeight: '18px' },
            },
            h('span', { style: { flex: 1, minWidth: 0, overflowWrap: 'anywhere' } }, field.label),
            h('span', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 11 } }, field.type),
            field.required ? h('span', { style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 10 } }, '*') : null))))
          : null,
        h(RailSection, { title: t('rules') + ` (${(node.rules || []).length})` },
          (node.rules || []).length === 0
            ? h('p', { style: { margin: 0, fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } }, t('noRules'))
            : (node.rules || []).map((rule, index) => h('div', {
              key: rule.id || index,
              style: {
                marginBottom: 8,
                padding: '8px 10px',
                borderRadius: 8,
                background: 'var(--dsw-alias-bg-layer-2)',
                border: '1px solid var(--dsw-alias-border-l1)',
                fontSize: 12,
                lineHeight: '18px',
              },
            },
            h('div', { style: { display: 'flex', gap: 6, alignItems: 'baseline' } },
              h('span', { style: { fontWeight: 600, flex: 1, minWidth: 0 } }, rule.name),
              h('span', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 10 } }, rule.kind)),
            rule.condition ? h('div', { style: { color: 'var(--dsw-alias-label-secondary)', marginTop: 2 } }, `${t('condition')}：${rule.condition}`) : null,
            h('div', { style: { marginTop: 2, overflowWrap: 'anywhere' } }, rule.action),
            rule.exception ? h('div', { style: { marginTop: 2, color: 'var(--dsw-alias-state-error-primary)' } }, rule.exception) : null))),
        h(RailSection, { title: t('documents') + ` (${(node.documents || []).length})` },
          (node.documents || []).length === 0
            ? h('p', { style: { margin: 0, fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } }, t('noDocuments'))
            : (node.documents || []).map((document, index) => h('div', {
              key: document.id || index,
              style: {
                marginBottom: 8,
                padding: '8px 10px',
                borderRadius: 8,
                background: 'var(--dsw-alias-bg-layer-2)',
                border: '1px solid var(--dsw-alias-border-l1)',
                fontSize: 12,
                lineHeight: '18px',
              },
            },
            h('div', { style: { display: 'flex', gap: 6, alignItems: 'baseline' } },
              h('span', { style: { fontWeight: 600, flex: 1, minWidth: 0, overflowWrap: 'anywhere' } }, document.name),
              h(Badge, { color: DOCUMENT_COLORS[document.category] || DOCUMENT_COLORS.other }, t(DOCUMENT_KEYS[document.category] || 'documentOther'))),
            document.timing ? h('div', { style: { marginTop: 2, color: 'var(--dsw-alias-label-secondary)' } }, `${t('generatedAt')}：${document.timing}`) : null,
            document.code ? h('div', { style: { marginTop: 2, color: 'var(--dsw-alias-label-tertiary)' } }, `No. ${document.code}`) : null,
            document.notes ? h('div', { style: { marginTop: 2, color: 'var(--dsw-alias-label-tertiary)' } }, document.notes) : null,
            h('div', { style: { marginTop: 4, paddingTop: 4, borderTop: '1px solid var(--dsw-alias-border-l1)' } },
              (document.fields || []).length === 0
                ? h('div', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: 11 } }, t('noFields'))
                : (document.fields || []).map((field, fieldIndex) => h('div', {
                  key: field.id || fieldIndex,
                  style: { display: 'flex', gap: 6, alignItems: 'baseline', fontSize: 11, lineHeight: '17px', color: 'var(--dsw-alias-label-secondary)' },
                },
                h('span', { style: { flex: 1, minWidth: 0, overflowWrap: 'anywhere' } }, field.label),
                h('span', { style: { color: 'var(--dsw-alias-label-tertiary)' } }, field.type),
                field.required ? h('span', { style: { color: 'var(--dsw-alias-state-error-primary)' } }, '*') : null)))))),
        h(RailSection, { title: `${t('in')} / ${t('out')}` },
          incoming.concat(outgoing).map(flow => h('div', {
            key: flow.id,
            style: { fontSize: 11, lineHeight: '17px', color: 'var(--dsw-alias-label-secondary)', overflowWrap: 'anywhere' },
          }, `${flow.id}：${flow.from} → ${flow.to}${flow.isDefault ? `（${t('defaultBranch')}）` : flow.condition ? `（${flow.condition}）` : ''}`))))
    }

    function GapList({ active, onSelect, t }) {
      const [filter, setFilter] = React.useState('all')
      const issues = (active.issues || []).filter(issue => filter === 'all' || issue.severity === filter)
      const counts = { error: 0, warning: 0, info: 0 }
      for (const issue of active.issues || []) if (counts[issue.severity] !== undefined) counts[issue.severity] += 1
      const chips = [
        { key: 'all', label: `${t('gaps')} ${(active.issues || []).length}`, color: 'var(--dsw-alias-label-secondary)' },
        { key: 'error', label: `${t('errors')} ${counts.error}`, color: SEVERITY_COLORS.error },
        { key: 'warning', label: `${t('warnings')} ${counts.warning}`, color: SEVERITY_COLORS.warning },
        { key: 'info', label: `${t('infos')} ${counts.info}`, color: SEVERITY_COLORS.info },
      ]
      return h('div', null,
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 } },
          chips.map(chip => h('button', {
            key: chip.key,
            type: 'button',
            onClick: () => setFilter(chip.key),
            style: Object.assign({}, badgeStyles(chip.color, filter === chip.key), { cursor: 'pointer', font: 'inherit', fontSize: 11 }),
          }, chip.label))),
        issues.length === 0
          ? h('p', { style: { margin: 0, fontSize: 12, lineHeight: '19px', color: 'var(--dsw-alias-state-success-primary)' } }, t('noIssues'))
          : h('ul', { style: { listStyle: 'none', margin: 0, padding: 0 } }, issues.slice(0, 60).map((issue, index) => h('li', {
            key: index,
            style: { display: 'flex', gap: 8, padding: '5px 0', borderBottom: index === Math.min(issues.length, 60) - 1 ? 'none' : '1px solid var(--dsw-alias-border-l1)' },
          },
          h(SeverityDot, { severity: issue.severity }),
          h('button', {
            type: 'button',
            onClick: () => { if (issue.entityId && (active.model.nodes || []).some(node => node.id === issue.entityId)) onSelect(issue.entityId) },
            style: {
              flex: 1,
              minWidth: 0,
              padding: 0,
              border: 0,
              background: 'transparent',
              color: 'var(--dsw-alias-label-secondary)',
              font: 'inherit',
              fontSize: 12,
              lineHeight: '18px',
              textAlign: 'left',
              overflowWrap: 'anywhere',
              cursor: issue.entityId ? 'pointer' : 'default',
            },
          }, issue.message)))))
    }

    function ErView({ active, t, cwdQuery }) {
      const model = active.model || {}
      const entities = model.entities || []
      const relations = model.relations || []
      if (entities.length === 0) {
        return h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto', padding: 16 } },
          h('p', { style: { margin: 0, maxWidth: 560, fontSize: 12, lineHeight: '19px', color: 'var(--dsw-alias-label-tertiary)' } }, t('noEr')))
      }
      const entityById = new Map(entities.map(entity => [entity.id, entity]))
      const table = (headers, rows) => h('div', { style: { overflowX: 'auto', marginTop: 8, border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 8 } },
        h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 11, lineHeight: '18px' } },
          h('thead', null, h('tr', null, headers.map(header => h('th', {
            key: header,
            style: { padding: '6px 8px', textAlign: 'left', whiteSpace: 'nowrap', fontWeight: 600, color: 'var(--dsw-alias-label-tertiary)', borderBottom: '1px solid var(--dsw-alias-border-l1)' },
          }, header)))),
          h('tbody', null, rows.map((row, rowIndex) => h('tr', { key: rowIndex },
            row.map((value, cellIndex) => h('td', {
              key: cellIndex,
              style: { padding: '6px 8px', verticalAlign: 'top', color: 'var(--dsw-alias-label-secondary)', borderBottom: rowIndex === rows.length - 1 ? 'none' : '1px solid var(--dsw-alias-border-l1)', overflowWrap: 'anywhere' },
            }, value)))))))
      const svg = active.er && active.er.svg
      return h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 16 } },
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } },
          h('div', { style: { flex: 1, minWidth: 160, fontSize: 14, fontWeight: 600 } }, t('erDiagram')),
          h('a', { href: `/bpmn-studio/file?id=${encodeURIComponent(active.id)}&format=er${cwdQuery}`, download: `${active.id}-er.svg`, style: linkStyles }, t('downloadEr')),
          h('a', { href: `/bpmn-studio/file?id=${encodeURIComponent(active.id)}&format=dictionary${cwdQuery}`, download: `${active.id}-data-dictionary.csv`, style: linkStyles }, t('downloadDictionary'))),
        svg
          ? h('img', {
            src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
            alt: t('erDiagram'),
            style: { width: '100%', height: 'auto', border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 8, background: '#ffffff' },
          })
          : null,
        h('div', null,
          h('div', { style: { fontSize: 14, fontWeight: 600 } }, t('relations')),
          relations.length === 0
            ? h('p', { style: { margin: '8px 0 0', fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } }, t('noRelations'))
            : table(
              [t('fromEntity'), t('toEntity'), t('relationType'), t('fromField'), t('toField'), t('fieldDescription')],
              relations.map(relation => {
                const from = entityById.get(relation.from)
                const to = entityById.get(relation.to)
                const fromField = from?.fields?.find(field => field.id === relation.fromField)
                const toField = to?.fields?.find(field => field.id === relation.toField)
                return [from?.name || relation.from, to?.name || relation.to, relation.type, fromField?.name || '—', toField?.name || '—', relation.description || '—']
              }),
            )),
        ...entities.map(entity => h('div', { key: entity.id },
          h('div', { style: { fontSize: 13, fontWeight: 600 } }, `${entity.name}（${entity.tableName || entity.id}）`),
          entity.description ? h('p', { style: { margin: '4px 0 0', fontSize: 12, lineHeight: '19px', color: 'var(--dsw-alias-label-tertiary)' } }, entity.description) : null,
          (entity.fields || []).length === 0
            ? h('p', { style: { margin: '8px 0 0', fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' } }, t('noFields'))
            : table(
              [t('fieldName'), t('fieldLabel'), t('fieldType'), t('fieldLength'), t('required'), t('fieldKey'), t('defaultValue'), t('fieldDescription')],
              (entity.fields || []).map(field => [
                field.name,
                field.label || field.name,
                field.type,
                field.length || '—',
                field.required ? '✓' : '—',
                field.primaryKey ? 'PK' : field.foreignKey ? 'FK' : '—',
                field.defaultValue || '—',
                field.description || '—',
              ]),
            ))))
    }

    function SummaryBlock({ active, t }) {
      const stats = active.stats || {}
      const platforms = active.model.platforms || []
      const platformColors = platformColorMap(platforms)
      return h('div', null,
        h(RailSection, { title: t('goal') },
          h('p', { style: { margin: 0, fontSize: 12, lineHeight: '19px', color: active.goal ? 'var(--dsw-alias-label-secondary)' : 'var(--dsw-alias-label-tertiary)' } }, active.goal || active.description || t('noDescription'))),
        h(RailSection, { title: t('legend') },
          platforms.length === 0
            ? h('p', { style: { margin: 0, fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' } }, t('platformOther'))
            : platforms.map(platform => h('div', {
            key: platform.id,
            style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, lineHeight: '20px', color: 'var(--dsw-alias-label-secondary)' },
          },
          h('span', { style: { width: 14, height: 4, borderRadius: 2, background: platformColors.get(platform.id) } }),
          `${platform.name} · ${t(PLATFORM_KIND_KEYS[platform.kind] || 'platformOther')}`))),
        h(RailSection, { title: t('selectNode') },
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 } },
            [['roles', stats.roles], ['departments', stats.departments], ['positions', stats.positions], ['platforms', stats.platforms], ['forms', stats.forms], ['nodes', stats.nodes], ['flows', stats.flows], ['groups', stats.groups], ['documents', stats.documents], ['entity', stats.entities], ['relations', stats.relations]].map(([key, value]) => h('div', {
              key,
              style: { padding: '8px 10px', borderRadius: 8, background: 'var(--dsw-alias-bg-layer-2)', border: '1px solid var(--dsw-alias-border-l1)' },
            },
            h('div', { style: { fontSize: 16, fontWeight: 600 } }, String(value || 0)),
            h('div', { style: { fontSize: 10, color: 'var(--dsw-alias-label-tertiary)' } }, t(key)))))))
    }

    function ScenarioList({ processes, activeId, onPick, t }) {
      return h(RailSection, { title: `${t('scenarios')} (${processes.length})` },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
          processes.map(scenario => h('button', {
            key: scenario.id,
            type: 'button',
            onClick: () => onPick(scenario.id),
            title: scenario.id,
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              width: '100%',
              padding: '7px 9px',
              borderRadius: 8,
              border: '1px solid ' + (scenario.id === activeId ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l1)'),
              background: scenario.id === activeId ? 'var(--dsw-alias-bg-layer-2)' : 'transparent',
              color: 'var(--dsw-alias-label-primary)',
              font: 'inherit',
              fontSize: 12,
              textAlign: 'left',
              cursor: 'pointer',
            },
          },
          h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, scenario.name),
          h('span', { style: { flex: 'none', color: 'var(--dsw-alias-label-tertiary)', fontSize: 10 } }, `${scenario.nodes} ${t('nodes')}`)))),
        h('p', { style: { margin: '8px 0 0', fontSize: 11, lineHeight: '17px', color: 'var(--dsw-alias-label-tertiary)' } }, t('scenariosHint')))
    }

    function EmptyState({ error, onReload, t }) {
      return h('div', {
        style: {
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 40,
          textAlign: 'center',
          color: 'var(--dsw-alias-label-secondary)',
        },
      },
      h('div', { style: { color: 'var(--dsw-alias-label-tertiary)', marginBottom: 14 } }, h(PanelIcon, { size: 44 })),
      h('h2', { style: { margin: '0 0 6px', fontSize: 16, fontWeight: 600, color: 'var(--dsw-alias-label-primary)' } }, t('emptyTitle')),
      error ? h('p', { style: { margin: '0 0 10px', maxWidth: 520, fontSize: 12, lineHeight: '19px', color: 'var(--dsw-alias-state-error-primary)' } }, t('error') + ' ' + error) : null,
      h('p', { style: { margin: '0 0 8px', maxWidth: 520, fontSize: 13, lineHeight: '20px' } }, t('emptyBody')),
      h('p', { style: { margin: '0 0 16px', maxWidth: 560, fontSize: 12, lineHeight: '19px', color: 'var(--dsw-alias-label-tertiary)' } }, t('emptyExample')),
      h(ToolbarButton, { label: t('refresh'), onClick: onReload }))
    }

    function Page(props) {
      const t = props.t
      const wide = useWide()
      const useSessions = props.useSessions
      const cwd = typeof useSessions === 'function'
        ? useSessions(s => {
          const rows = Object.values(s.byId || {})
          const current = rows.find(row => ((row.retainedBy && row.retainedBy.mainView) || 0) > 0)
          return current && typeof current.cwd === 'string' ? current.cwd : ''
        })
        : ''
      const [reloadKey, setReloadKey] = React.useState(0)
      const [selectedId, setSelectedId] = React.useState(null)
      const [processId, setProcessId] = React.useState('')
      const [zoom, setZoom] = React.useState(1)
      const [tab, setTab] = React.useState('diagram')
      const [fullscreen, setFullscreen] = React.useState(false)
      const { state, error } = useBpmnState(reloadKey, processId, cwd)
      const active = state && state.active
      const onReload = () => setReloadKey(value => value + 1)
      React.useEffect(() => {
        if (!fullscreen) return undefined
        const onKeyDown = event => {
          if (event.key === 'Escape') setFullscreen(false)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [fullscreen])
      const coverageColor = !active ? 'var(--dsw-alias-label-tertiary)'
        : active.coverage >= 85 ? 'var(--dsw-alias-state-success-primary)'
          : active.coverage >= 60 ? 'var(--dsw-alias-state-warn-primary)'
            : 'var(--dsw-alias-state-error-primary)'
      if (!active) {
        return h('div', { style: pageStyles }, h(EmptyState, { error, onReload, t }))
      }
      let updatedLabel = String(active.updatedAt || '')
      if (updatedLabel !== '') {
        const date = new Date(updatedLabel)
        if (!Number.isNaN(date.getTime())) updatedLabel = date.toLocaleString()
      }

      const selectNode = id => setSelectedId(current => (current === id ? null : id))
      const selected = selectedId && (active.model.nodes || []).some(node => node.id === selectedId) ? selectedId : null
      const cwdQuery = cwd ? `&cwd=${encodeURIComponent(cwd)}` : ''
      return h('div', { style: pageStyles },
        h('header', { style: { flex: 'none', padding: wide ? '22px 24px 12px' : '16px 14px 10px', borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
          h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 } },
            h('div', { style: { flex: 1, minWidth: 200 } },
              h('h1', { style: { margin: 0, fontSize: 18, lineHeight: '26px', fontWeight: 600 } }, active.name),
              h('p', { style: { margin: '2px 0 0', fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-tertiary)' } },
                t('subtitle'))),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
              h(Badge, { color: coverageColor, filled: true }, `${active.coverage}% ${t('coverage')}`),
              h(Badge, { color: active.closed ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-warn-primary)' }, active.closed ? t('closed') : t('open')),
              h(ToolbarButton, { label: t('refresh'), onClick: onReload }))),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 } },
            state.processes.length > 1
              ? h('select', {
                value: active.id,
                onChange: event => { setProcessId(event.target.value); setSelectedId(null) },
                title: t('processes'),
                style: { height: 26, borderRadius: 6, border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-primary)', fontSize: 12 },
              }, state.processes.map(process => h('option', { key: process.id, value: process.id }, `${process.name} (${process.id})`)))
              : h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' } }, `#${active.id}`),
            h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' } },
              `${active.stats.nodes} ${t('nodes')} · ${active.stats.flows} ${t('flows')} · ${t('updated')} ${updatedLabel}`),
            h('span', { style: { flex: 1 } }),
            h('a', { href: `/bpmn-studio/file?id=${encodeURIComponent(active.id)}&format=bpmn${cwdQuery}`, download: `${active.id}.bpmn`, style: linkStyles }, t('downloadBpmn')),
            h('a', { href: `/bpmn-studio/file?id=${encodeURIComponent(active.id)}&format=md${cwdQuery}`, download: `${active.id}.md`, style: linkStyles }, t('downloadDoc')),
            h('a', { href: `/bpmn-studio/file?id=${encodeURIComponent(active.id)}&format=docx${cwdQuery}`, download: `${active.id}.docx`, style: linkStyles }, t('downloadWord')))),

        h('div', { style: { flex: 1, minHeight: 0, display: 'flex' } },
          h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' } },
            h('div', { style: { flex: 'none', display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
              ['diagram', 'er', 'gaps'].map(key => h('button', {
                key,
                type: 'button',
                onClick: () => setTab(key),
                style: {
                  height: 26,
                  padding: '0 10px',
                  borderRadius: 6,
                  border: 0,
                  background: tab === key ? 'var(--dsw-alias-bg-layer-2)' : 'transparent',
                  color: tab === key ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-tertiary)',
                  fontSize: 12,
                  fontWeight: tab === key ? 600 : 400,
                  cursor: 'pointer',
                },
              }, key === 'diagram' ? t('diagram') : key === 'er' ? t('er') : `${t('gaps')} (${(active.issues || []).length})`)),
              h('span', { style: { flex: 1 } }),
              tab === 'diagram' ? h('div', { style: { display: 'flex', gap: 4 } },
                h(ToolbarButton, { label: t('fullscreen'), onClick: () => setFullscreen(true) }),
                h(ToolbarButton, { label: '−', title: t('zoomOut'), onClick: () => setZoom(value => Math.max(0.5, Math.round((value - 0.1) * 10) / 10)) }),
                h(ToolbarButton, { label: '100%', title: t('zoomIn'), onClick: () => setZoom(1) }),
                h(ToolbarButton, { label: '+', title: t('zoomIn'), onClick: () => setZoom(value => Math.min(1.6, Math.round((value + 0.1) * 10) / 10)) })) : null),
            tab === 'diagram'
              ? h(DiagramViewport, { active, selectedId: selected, onSelect: selectNode, t, zoom })
              : tab === 'er'
                ? h(ErView, { active, t, cwdQuery })
                : h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto', background: 'var(--dsw-alias-bg-base)' } },
                  h('div', { style: { padding: 16, maxWidth: 760 } }, h(GapList, { active, onSelect: selectNode, t })))),
          wide || selected
            ? h('aside', {
              style: {
                flex: 'none',
                width: wide ? 320 : '100%',
                maxWidth: wide ? 360 : 'none',
                minWidth: wide ? 260 : 0,
                borderLeft: wide ? '1px solid var(--dsw-alias-border-l1)' : 'none',
                overflow: 'auto',
                padding: 16,
                background: 'var(--dsw-alias-bg-base)',
              },
            },
            selected
              ? h(NodeDetail, { active, nodeId: selected, onClose: () => setSelectedId(null), t })
              : h('div', null,
                h(ScenarioList, {
                  processes: state.processes,
                  activeId: active.id,
                  onPick: id => { setProcessId(id); setSelectedId(null) },
                  t,
                }),
                h(SummaryBlock, { active, t }),
                h(RailSection, { title: `${t('next')} (${(active.issues || []).length})` }, h(GapList, { active, onSelect: selectNode, t })),
                h(RailSection, { title: t('files') },
                  h('div', { style: { fontSize: 11, lineHeight: '18px', color: 'var(--dsw-alias-label-tertiary)', overflowWrap: 'anywhere' } },
                    `${active.id}.bpmn · ${active.id}.md · ${active.id}.docx · ${active.id}-er.svg · ${active.id}-data-dictionary.csv · ${active.id}.json`))))
            : null),
        fullscreen
          ? h('div', {
            role: 'dialog',
            'aria-modal': true,
            'aria-label': active.name,
            style: {
              position: 'fixed',
              inset: 0,
              zIndex: 1000,
              display: 'flex',
              flexDirection: 'column',
              minWidth: 0,
              minHeight: 0,
              background: 'var(--dsw-alias-bg-base)',
              color: 'var(--dsw-alias-label-primary)',
            },
          },
          h('div', { style: { flex: 'none', display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px', borderBottom: '1px solid var(--dsw-alias-border-l1)' } },
            h('div', { style: { flex: 1, minWidth: 0 } },
              h('div', { style: { fontSize: 14, lineHeight: '20px', fontWeight: 600, overflowWrap: 'anywhere' } }, active.name),
              h('div', { style: { fontSize: 11, lineHeight: '18px', color: 'var(--dsw-alias-label-tertiary)' } },
                `${active.stats.nodes} ${t('nodes')} · ${active.stats.flows} ${t('flows')}`)),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' } },
              h(ToolbarButton, { label: '−', title: t('zoomOut'), onClick: () => setZoom(value => Math.max(0.5, Math.round((value - 0.1) * 10) / 10)) }),
              h(ToolbarButton, { label: '100%', title: t('zoomIn'), onClick: () => setZoom(1) }),
              h(ToolbarButton, { label: '+', title: t('zoomIn'), onClick: () => setZoom(value => Math.min(1.6, Math.round((value + 0.1) * 10) / 10)) }),
              h(ToolbarButton, { label: t('exitFullscreen'), onClick: () => setFullscreen(false) }))),
          h('div', { style: { flex: 1, minHeight: 0, display: 'flex' } },
            h(DiagramViewport, { active, selectedId: selected, onSelect: selectNode, t, zoom }),
            selected
              ? h('aside', { style: { flex: 'none', width: 320, maxWidth: '40vw', overflow: 'auto', borderLeft: '1px solid var(--dsw-alias-border-l1)', padding: 16, background: 'var(--dsw-alias-bg-base)' } },
                h(NodeDetail, { active, nodeId: selected, onClose: () => setSelectedId(null), t }))
              : null))
          : null)
    }

    const pageStyles = {
      display: 'flex',
      flexDirection: 'column',
      width: '100%',
      height: '100%',
      minWidth: 0,
      minHeight: 0,
      overflow: 'hidden',
      color: 'var(--dsw-alias-label-primary)',
      background: 'var(--dsw-alias-bg-base)',
      fontSize: 13,
      lineHeight: 1.5,
    }

    const linkStyles = {
      height: 26,
      display: 'inline-flex',
      alignItems: 'center',
      padding: '0 9px',
      borderRadius: 6,
      border: '1px solid var(--dsw-alias-border-l2)',
      color: 'var(--dsw-alias-label-secondary)',
      fontSize: 11,
      textDecoration: 'none',
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const locale = ctx.get('locale')
        let t = key => (ZH[key] || EN[key] || key)
        if (locale) {
          ctx.effect(() => locale.register(NS, 'en', EN), 'bpmn-studio: en dictionary')
          ctx.effect(() => locale.register(NS, 'zh', ZH), 'bpmn-studio: zh dictionary')
          t = locale.bind(NS)
        }
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          inject: () => ({ t }),
        }, Page))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 30,
          locale: NS,
          label: () => t('panel'),
        }, PanelIcon))
      },
    }
  },
})
