window.__ModuleLoader__.load({
  id: '@local/dsh-tree-sitter',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'treeSitterWorkbench'
    const PANEL_ID = 'tree-sitter-workbench'

    const EN = {
      panel: 'Tree-sitter workbench',
      title: 'Tree-sitter workbench',
      subtitle: 'Project structure, plan progress, and verification status from tree-sitter.',
      workspace: 'Workspace',
      refresh: 'Refresh',
      project: 'Project',
      plan: 'Plan',
      projectContext: 'Project context',
      goalPlan: 'Goal graph & plan',
      projectContextHint: 'AST coverage and available carriers for planning; the goal graph is the development target.',
      parsed: 'parsed',
      unsupported: 'unsupported',
      skipped: 'skipped',
      astSymbols: 'AST symbols',
      loading: 'Loading…',
      error: 'Unable to read the tree-sitter state.',
      noPlan: 'No active plan.',
      noPlanHint: 'Write .tree-sitter/plan.json and run tree_sitter_dev plan_validate.',
      files: 'Files',
      symbols: 'Symbols',
      endpoints: 'Endpoints',
      components: 'Components',
      bpmn: 'BPMN',
      docs: 'Docs',
      syntax: 'Syntax errors',
      requirement: 'Requirement',
      progress: 'Progress',
      tasks: 'Tasks',
      acceptance: 'Acceptance',
      plannedFiles: 'Planned files',
      diagnostics: 'Syntax diagnostics',
      drift: 'Drift',
      planChanged: 'The plan changed after validation. Run tree_sitter_dev plan_validate again.',
      goalGraph: 'Goal graph',
      roles: 'Roles',
      interactions: 'Interactions',
      dataStructures: 'Data structures',
      execution: 'Execution order',
      baseline: 'Baseline',
      validatedAt: 'validated',
      none: 'none',
      status_pass: 'pass',
      status_fail: 'fail',
      status_done: 'done',
      status_not_started: 'not started',
      status_in_progress: 'in progress',
      status_pending: 'pending',
      status_blocked: 'blocked',
      status_needs_evidence: 'needs evidence',
      status_missing: 'missing',
      status_unknown: 'unknown',
    }

    const ZH = {
      panel: 'Tree-sitter 工作台',
      title: 'Tree-sitter 工作台',
      subtitle: '项目结构、方案进度与验证状态。',
      workspace: '工作区',
      refresh: '刷新',
      project: '项目',
      plan: '方案',
      projectContext: '项目上下文',
      goalPlan: '目标图与方案',
      projectContextHint: 'AST 解析覆盖与可用于规划的载体；目标图才是开发目标。',
      parsed: '已解析',
      unsupported: '不支持',
      skipped: '跳过',
      astSymbols: 'AST 符号',
      loading: '加载中…',
      error: '无法读取 tree-sitter 状态。',
      noPlan: '当前没有方案。',
      noPlanHint: '写入 .tree-sitter/plan.json，然后运行 tree_sitter_dev plan_validate。',
      files: '文件',
      symbols: '符号',
      endpoints: '端点',
      components: '组件',
      bpmn: 'BPMN',
      docs: '文档',
      syntax: '语法错误',
      requirement: '需求',
      progress: '进度',
      tasks: '任务',
      acceptance: '验收标准',
      plannedFiles: '计划文件',
      diagnostics: '语法诊断',
      drift: '漂移',
      planChanged: '方案在验证后被修改，请重新运行 tree_sitter_dev plan_validate。',
      goalGraph: '目标图',
      roles: '角色',
      interactions: '交互',
      dataStructures: '数据结构',
      execution: '执行顺序',
      baseline: '基线',
      validatedAt: '验证于',
      none: '无',
      status_pass: '通过',
      status_fail: '失败',
      status_done: '完成',
      status_not_started: '未开始',
      status_in_progress: '进行中',
      status_pending: '待处理',
      status_blocked: '阻塞',
      status_needs_evidence: '待测试证据',
      status_missing: '缺失',
      status_unknown: '未知',
    }

    const styles = {
      page: {
        padding: '16px',
        color: 'var(--dsw-alias-label-primary)',
        background: 'var(--dsw-alias-bg-base)',
        minHeight: '100%',
        overflow: 'auto',
        fontFamily: 'inherit',
        fontSize: '13px',
        lineHeight: 1.45,
      },
      header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', marginBottom: '12px' },
      title: { fontSize: '18px', margin: 0, fontWeight: 600 },
      subtitle: { margin: '4px 0 0', color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' },
      path: {
        margin: '4px 0 0',
        color: 'var(--dsw-alias-label-secondary)',
        fontSize: '12px',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        wordBreak: 'break-all',
      },
      h2: { fontSize: '14px', margin: '16px 0 8px', fontWeight: 600 },
      h3: { fontSize: '13px', margin: '12px 0 6px', fontWeight: 600 },
      card: {
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: '8px',
        padding: '12px',
        background: 'var(--dsw-alias-bg-layer-1)',
        marginBottom: '12px',
      },
      muted: { color: 'var(--dsw-alias-label-secondary)' },
      row: { display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'baseline' },
      grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '8px' },
      metric: { border: '1px solid var(--dsw-alias-border-l1)', borderRadius: '6px', padding: '8px', background: 'var(--dsw-alias-bg-layer-2)' },
      metricLabel: { color: 'var(--dsw-alias-label-secondary)', fontSize: '11px' },
      metricValue: { fontSize: '18px', fontWeight: 600, marginTop: '2px' },
      button: {
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-layer-1)',
        color: 'var(--dsw-alias-label-primary)',
        borderRadius: '6px',
        padding: '4px 10px',
        cursor: 'pointer',
        fontSize: '12px',
        whiteSpace: 'nowrap',
      },
      list: { margin: '6px 0 0', paddingLeft: '18px' },
      item: { marginBottom: '3px' },
      code: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '12px' },
      error: { color: 'var(--dsw-alias-state-error-primary)' },
      warn: { color: 'var(--dsw-alias-state-warn-primary)' },
      success: { color: 'var(--dsw-alias-state-success-primary)' },
      idle: { color: 'var(--dsw-alias-state-idle-primary)' },
    }

    function statusColor(status) {
      if (status === 'pass' || status === 'done') return 'var(--dsw-alias-state-success-primary)'
      if (status === 'fail' || status === 'blocked' || status === 'missing') return 'var(--dsw-alias-state-error-primary)'
      if (status === 'needs_evidence' || status === 'in_progress') return 'var(--dsw-alias-state-warn-primary)'
      return 'var(--dsw-alias-state-idle-primary)'
    }

    function statusLabel(t, status) {
      return t('status_' + status)
    }

    function Badge({ t, status }) {
      const color = statusColor(status)
      return h('span', {
        style: {
          display: 'inline-block',
          padding: '1px 6px',
          borderRadius: '999px',
          fontSize: '11px',
          border: '1px solid ' + color,
          color,
          whiteSpace: 'nowrap',
        },
      }, statusLabel(t, status))
    }

    function Metric({ label, value }) {
      return h('div', { style: styles.metric },
        h('div', { style: styles.metricLabel }, label),
        h('div', { style: styles.metricValue }, String(value)))
    }

    function ProjectView({ profile, t }) {
      if (profile === null || profile === undefined) return null
      const languages = Object.entries(profile.files?.byLanguage ?? {})
        .map(([language, count]) => `${language} ${count}`)
        .join(' · ') || t('none')
      const components = profile.components ?? []
      const endpoints = profile.endpoints ?? []
      const bpmn = profile.bpmn ?? []
      const docs = profile.docs ?? []
      const syntax = profile.syntax ?? []
      return h('section', null,
        h('h2', { style: styles.h2 }, t('projectContext')),
        h('div', { style: styles.card },
          h('p', { style: { ...styles.muted, margin: '0 0 8px' } }, t('projectContextHint')),
          h('div', { style: styles.grid },
            h(Metric, { label: t('files'), value: profile.files?.total ?? 0 }),
            h(Metric, { label: t('astSymbols'), value: profile.symbols ?? 0 }),
            h(Metric, { label: t('endpoints'), value: endpoints.length }),
            h(Metric, { label: t('components'), value: components.length }),
            h(Metric, { label: t('bpmn'), value: bpmn.length }),
            h(Metric, { label: t('docs'), value: docs.length }),
            h(Metric, { label: t('syntax'), value: syntax.length })),
          h('p', { style: { ...styles.muted, margin: '8px 0 0' } }, languages),
          h('p', { style: { ...styles.muted, margin: '4px 0 0' } },
            `${t('parsed')} ${profile.files?.parsed ?? 0} / ${profile.files?.total ?? 0} · ${t('unsupported')} ${profile.files?.unsupported ?? 0}${(profile.files?.skipped ?? 0) > 0 ? ` · ${t('skipped')} ${profile.files.skipped}` : ''}`)),
        components.length > 0 && h('div', { style: styles.card },
          h('h3', { style: styles.h3 }, t('components')),
          h('ul', { style: styles.list },
            components.slice(0, 10).map(item => h('li', { key: item.file, style: styles.item },
              h('span', { style: styles.code }, item.file), ' [', item.kind, ']')))),
        endpoints.length > 0 && h('div', { style: styles.card },
          h('h3', { style: styles.h3 }, t('endpoints')),
          h('ul', { style: styles.list },
            endpoints.slice(0, 12).map(item => h('li', { key: `${item.file}:${item.line}:${item.method}:${item.path}`, style: styles.item },
              h('span', { style: styles.code }, `${item.method} ${item.path}`), ' — ', item.file, ':', item.line)))),
        bpmn.length > 0 && h('div', { style: styles.card },
          h('h3', { style: styles.h3 }, t('bpmn')),
          h('ul', { style: styles.list },
            bpmn.slice(0, 10).map(item => h('li', { key: item.file, style: styles.item },
              h('span', { style: styles.code }, item.file), ': ',
              (item.processes ?? []).slice(0, 5).map(process => `${process.id || '?'} ${process.name || ''}`).join(' · '))))),
        docs.length > 0 && h('div', { style: styles.card },
          h('h3', { style: styles.h3 }, t('docs')),
          h('ul', { style: styles.list },
            docs.slice(0, 8).map(item => h('li', { key: item.file, style: styles.item },
              h('span', { style: styles.code }, item.file), ` (${(item.headings ?? []).length})`)))),
        syntax.length > 0 && h('div', { style: styles.card },
          h('h3', { style: { ...styles.h3, ...styles.error } }, t('syntax')),
          h('ul', { style: styles.list },
            syntax.slice(0, 6).map((item, index) => h('li', { key: `${item.file}:${item.line}:${index}`, style: { ...styles.item, ...styles.error } },
              h('span', { style: styles.code }, `${item.file}:${item.line}:${item.column}`), ' ', item.message)))))
    }

    function refKey(value) {
      if (typeof value === 'string') return value
      if (value !== null && typeof value === 'object') return value.id ?? value.name
      return undefined
    }

    function GoalGraphView({ plan, t }) {
      const roles = plan.roles ?? []
      const interactions = plan.interactions ?? []
      const dataStructures = plan.dataStructures ?? []
      const files = plan.files ?? []
      if (roles.length === 0 && interactions.length === 0) return null
      const width = 640
      const height = 360
      const cx = width / 2
      const cy = height / 2
      const radius = Math.min(150, 70 + roles.length * 10)
      const positions = new Map()
      roles.forEach((role, index) => {
        const angle = -Math.PI / 2 + (2 * Math.PI * index) / Math.max(roles.length, 1)
        positions.set(refKey(role), { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) })
      })
      const dataNames = new Map(dataStructures.map(item => [refKey(item), item.name ?? item.id]))
      const edges = []
      interactions.forEach((interaction, index) => {
        const from = positions.get(refKey(interaction.from))
        const to = positions.get(refKey(interaction.to))
        if (from === undefined || to === undefined) return
        const dx = to.x - from.x
        const dy = to.y - from.y
        const length = Math.hypot(dx, dy) || 1
        const bend = (index % 2 === 0 ? 1 : -1) * 22
        const qx = (from.x + to.x) / 2 - (dy / length) * bend
        const qy = (from.y + to.y) / 2 + (dx / length) * bend
        const lx = 0.25 * from.x + 0.5 * qx + 0.25 * to.x
        const ly = 0.25 * from.y + 0.5 * qy + 0.25 * to.y
        const data = (interaction.dataStructures ?? []).map(item => dataNames.get(refKey(item)) ?? refKey(item)).filter(Boolean).join(', ')
        const text = `${interaction.name ?? interaction.id}${data === '' ? '' : ` · ${data}`}`
        edges.push(h('g', { key: `${interaction.id ?? index}-edge` },
          h('path', {
            d: `M ${from.x} ${from.y} Q ${qx} ${qy} ${to.x} ${to.y}`,
            fill: 'none',
            stroke: 'var(--dsw-alias-border-l2)',
            strokeWidth: 1.4,
            markerEnd: 'url(#tree-sitter-arrow)',
          }),
          h('text', {
            x: lx,
            y: ly,
            textAnchor: 'middle',
            fontSize: 10,
            fill: 'var(--dsw-alias-label-secondary)',
          }, text)))
      })
      const roleNodes = roles.map((role, index) => {
        const point = positions.get(refKey(role)) ?? { x: cx, y: cy }
        return h('g', { key: `${role.id ?? index}-node` },
          h('circle', {
            cx: point.x,
            cy: point.y,
            r: 26,
            fill: 'var(--dsw-alias-bg-layer-2)',
            stroke: 'var(--dsw-alias-brand-primary)',
            strokeWidth: 1.5,
          }),
          h('text', {
            x: point.x,
            y: point.y + 42,
            textAnchor: 'middle',
            fontSize: 12,
            fill: 'var(--dsw-alias-label-primary)',
          }, role.name ?? role.id))
      })
      return h('div', { style: styles.card },
        h('h3', { style: styles.h3 }, t('goalGraph')),
        h('svg', {
          viewBox: `0 0 ${width} ${height}`,
          style: { width: '100%', height: 'auto', maxWidth: '640px', display: 'block' },
          role: 'img',
          'aria-label': t('goalGraph'),
        },
        h('defs', null,
          h('marker', {
            id: 'tree-sitter-arrow',
            viewBox: '0 0 10 10',
            refX: 9,
            refY: 5,
            markerWidth: 6,
            markerHeight: 6,
            orient: 'auto-start-reverse',
          }, h('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: 'var(--dsw-alias-border-l2)' }))),
        edges,
        roleNodes),
        h('div', { style: { marginTop: '8px' } },
          h('div', { style: { ...styles.muted, fontSize: '12px' } }, t('roles')),
          h('ul', { style: styles.list },
            roles.map(role => h('li', { key: role.id ?? role.name, style: styles.item },
              h('strong', null, role.name ?? role.id), ' — ', role.responsibility ?? '',
              (role.interactions ?? []).length > 0 ? ` (${(role.interactions ?? []).join(', ')})` : ''))),
          interactions.length > 0 && h('div', { style: { ...styles.muted, fontSize: '12px', marginTop: '6px' } }, t('interactions')),
          interactions.length > 0 && h('ul', { style: styles.list },
            interactions.map(interaction => h('li', { key: interaction.id ?? interaction.name, style: styles.item },
              h('span', { style: styles.code }, interaction.id ?? interaction.name), ': ',
              `${interaction.from ?? '?'} → ${interaction.to ?? '?'}`,
              (interaction.dataStructures ?? []).length > 0 ? ` · ${(interaction.dataStructures ?? []).map(item => dataNames.get(refKey(item)) ?? refKey(item)).join(', ')}` : ''))),
          dataStructures.length > 0 && h('div', { style: { ...styles.muted, fontSize: '12px', marginTop: '6px' } }, t('dataStructures')),
          dataStructures.length > 0 && h('ul', { style: styles.list },
            dataStructures.map(item => h('li', { key: item.id ?? item.name, style: styles.item },
              h('span', { style: styles.code }, item.name ?? item.id), ' · ', (item.fields ?? []).map(field => `${field.name}: ${field.type}`).join(', ') || '—'))),
          files.some(file => (file.carriers ?? []).length > 0 || (file.methods ?? []).length > 0) && h('div', { style: { ...styles.muted, fontSize: '12px', marginTop: '6px' } }, t('plannedFiles')),
          files.some(file => (file.carriers ?? []).length > 0 || (file.methods ?? []).length > 0) && h('ul', { style: styles.list },
            files.filter(file => (file.carriers ?? []).length > 0 || (file.methods ?? []).length > 0).map(file => h('li', { key: file.path, style: styles.item },
              h('span', { style: styles.code }, file.path), ' ',
              (file.carriers ?? []).map(carrier => `${carrier.kind} ${carrier.name} [${carrier.role}]`).join(', '),
              (file.methods ?? []).length > 0 ? ` · methods: ${(file.methods ?? []).map(method => method.name).join(', ')}` : ''))),
          (plan.execution ?? []).length > 0 && h('div', { style: { ...styles.muted, fontSize: '12px', marginTop: '6px' } }, t('execution')),
          (plan.execution ?? []).length > 0 && h('ol', { style: styles.list },
            (plan.execution ?? []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((item, index) => h('li', { key: `${item.file}-${index}`, style: styles.item },
              h('span', { style: styles.code }, item.action ?? ''), ' ', item.file)))))
    }

    function PlanView({ plan, planError, t }) {
      if (plan === null || plan === undefined) {
        return h('section', null,
          h('h2', { style: styles.h2 }, t('goalPlan')),
          h('div', { style: styles.card },
            h('p', { style: { margin: 0 } }, t('noPlan')),
            h('p', { style: { ...styles.muted, margin: '4px 0 0' } }, t('noPlanHint')),
            planError && h('p', { style: { ...styles.error, margin: '8px 0 0' } }, planError)))
      }
      const tasks = plan.tasks ?? []
      const acceptance = plan.acceptance ?? []
      const files = plan.files ?? []
      const diagnostics = plan.diagnostics ?? []
      const drift = plan.drift ?? {}
      return h('section', null,
        h('h2', { style: styles.h2 }, t('goalPlan')),
        h('div', { style: styles.card },
          h('p', { style: { margin: '0 0 8px' } },
            h('strong', null, t('requirement')), ': ', plan.requirement),
          h('div', { style: styles.row },
            h(Badge, { t, status: plan.planChanged ? 'blocked' : 'done' }),
            h('span', { style: styles.muted },
              `${t('progress')}: ${plan.taskCounts?.done ?? 0}/${plan.taskCounts?.total ?? 0} ${t('tasks')} · ${plan.acCounts?.pass ?? 0}/${plan.acCounts?.total ?? 0} ${t('acceptance')}`)),
          plan.planChanged && h('p', { style: { ...styles.warn, margin: '8px 0 0' } }, t('planChanged')),
          plan.baseline?.validatedAt && h('p', { style: { ...styles.muted, margin: '6px 0 0' } },
            `${t('baseline')}: ${plan.baseline.validatedAt}`)),
        h(GoalGraphView, { plan, t }),
        h('div', { style: styles.card },
          h('h3', { style: styles.h3 }, t('acceptance')),
          h('ul', { style: styles.list },
            acceptance.map(ac => h('li', { key: ac.id, style: styles.item },
              h(Badge, { t, status: ac.status }), ' ',
              h('span', { style: styles.code }, ac.id), ' ', ac.text,
              (ac.checks ?? []).filter(check => check.status !== 'pass').map(check => h('div', {
                key: check.checkId,
                style: { ...styles.muted, marginLeft: '12px', fontSize: '12px' },
              }, `${check.checkId} [${statusLabel(t, check.status)}] ${check.message}`)))))),
        h('div', { style: styles.card },
          h('h3', { style: styles.h3 }, t('tasks')),
          tasks.length === 0
            ? h('p', { style: styles.muted }, t('none'))
            : h('ul', { style: styles.list },
              tasks.map(task => h('li', { key: task.id, style: styles.item },
                h(Badge, { t, status: task.status }), ' ',
                h('span', { style: styles.code }, task.id), ' ', task.title)))),
        h('div', { style: styles.card },
          h('h3', { style: styles.h3 }, t('plannedFiles')),
          files.length === 0
            ? h('p', { style: styles.muted }, t('none'))
            : h('ul', { style: styles.list },
              files.map(file => h('li', { key: file.path, style: styles.item },
                h(Badge, { t, status: file.status }), ' ',
                h('span', { style: styles.code }, file.path), ' ', file.change,
                (file.removedSymbols ?? []).length > 0 && h('span', { style: styles.error },
                  ` · removed ${file.removedSymbols.map(symbol => symbol.name).join(', ')}`))))),
        diagnostics.length > 0 && h('div', { style: styles.card },
          h('h3', { style: { ...styles.h3, ...styles.error } }, t('diagnostics')),
          h('ul', { style: styles.list },
            diagnostics.slice(0, 8).map((item, index) => h('li', { key: `${item.file}:${item.line}:${index}`, style: { ...styles.item, ...styles.error } },
              h('span', { style: styles.code }, `${item.file}:${item.line}:${item.column}`), ' ', item.message)))),
        ((drift.removedSymbols ?? []).length > 0 || (drift.missingModifiedFiles ?? []).length > 0) && h('div', { style: styles.card },
          h('h3', { style: { ...styles.h3, ...styles.warn } }, t('drift')),
          (drift.removedSymbols ?? []).length > 0 && h('ul', { style: styles.list },
            drift.removedSymbols.slice(0, 8).map((symbol, index) => h('li', { key: `${symbol.file}:${symbol.name}:${index}`, style: styles.item },
              `${symbol.file} [${symbol.kind}] ${symbol.name}`))),
          (drift.missingModifiedFiles ?? []).length > 0 && h('p', { style: styles.warn },
            drift.missingModifiedFiles.join(', '))))
    }

    function Page(props) {
      const t = props.t || (key => EN[key] || ZH[key] || key)
      const useSessions = props.useSessions
      const cwd = typeof useSessions === 'function'
        ? useSessions(session => {
          const rows = Object.values(session.byId || {})
          const current = rows.find(row => ((row.retainedBy && row.retainedBy.mainView) || 0) > 0)
          return current && typeof current.cwd === 'string' ? current.cwd : ''
        })
        : ''
      const [state, setState] = React.useState(null)
      const [error, setError] = React.useState('')
      const [reload, setReload] = React.useState(0)
      const workspacePath = state?.root ?? cwd ?? ''
      React.useEffect(() => {
        let alive = true
        let timer
        const load = async () => {
          try {
            const params = []
            if (cwd) params.push(`cwd=${encodeURIComponent(cwd)}`)
            if (reload > 0) params.push('refresh=1')
            const url = '/tree-sitter/state' + (params.length > 0 ? '?' + params.join('&') : '')
            const response = await fetch(url, { cache: 'no-store', headers: { accept: 'application/json' } })
            if (!response.ok) throw new Error('HTTP ' + response.status)
            const data = await response.json()
            if (!alive) return
            setState(data)
            setError('')
          } catch (failure) {
            if (alive) setError(String((failure && failure.message) || failure))
          }
          if (alive) timer = setTimeout(load, 3000)
        }
        load()
        return () => {
          alive = false
          if (timer) clearTimeout(timer)
        }
      }, [cwd, reload])
      return h('div', { style: styles.page },
        h('div', { style: styles.header },
          h('div', null,
            h('h1', { style: styles.title }, t('title')),
            h('p', { style: styles.subtitle }, t('subtitle')),
            workspacePath !== '' && h('p', { style: styles.path }, `${t('workspace')}: ${workspacePath}`)),
          h('button', {
            type: 'button',
            style: styles.button,
            onClick: () => setReload(value => value + 1),
          }, t('refresh'))),
        error && h('p', { style: { ...styles.error, margin: '0 0 12px' } }, `${t('error')} ${error}`),
        state === null
          ? h('p', { style: styles.muted }, t('loading'))
          : h('div', null,
            state.plan && h(PlanView, { plan: state.plan, planError: state.planError, t }),
            h(ProjectView, { profile: state.profile, t }),
            !state.plan && h(PlanView, { plan: state.plan, planError: state.planError, t })))
    }

    function PanelIcon({ size = 16 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': true,
      },
      h('path', { d: 'M12 6v5', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }),
      h('path', { d: 'M12 11l-5 5', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }),
      h('path', { d: 'M12 11l5 5', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }),
      h('circle', { cx: 12, cy: 5, r: 2, fill: 'currentColor' }),
      h('circle', { cx: 6, cy: 17, r: 2, fill: 'currentColor' }),
      h('circle', { cx: 18, cy: 17, r: 2, fill: 'currentColor' }))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const locale = ctx.get('locale')
        let t = key => (ZH[key] || EN[key] || key)
        if (locale) {
          ctx.effect(() => locale.register(NS, 'en', EN), 'tree-sitter: en dictionary')
          ctx.effect(() => locale.register(NS, 'zh', ZH), 'tree-sitter: zh dictionary')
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
          order: 31,
          locale: NS,
          label: () => t('panel'),
        }, PanelIcon))
      },
    }
  },
})
