/**
 * Browser half of dsh-code-map: renders `goal_graph` results inline.
 *
 * The Host persists the canonical graph as the tool result's presentationMeta,
 * so this card draws the target graph itself instead of parsing result text.
 * Bundles are loaded by the Web client's module loader; this file is the
 * package's `./client` export and follows the loader handoff shape.
 */
window.__ModuleLoader__.load({
  id: `dsh-code-map`,
  factory: require => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: `Module` })
    const React = require("react")
    const h = React.createElement

    const NS = `codeMap`
    const EN = {
      title: `Goal graph`,
      noGraph: `No graph in this result`,
      running: `Running`,
      preparing: `Preparing`,
      roles: `Roles`,
      files: `Files`,
      methods: `Methods`,
      interactions: `Interactions`,
      create: `Create`,
      modify: `Modify`,
      delete: `Delete`,
      legend: `solid: carrier / declares / implements · dashed: depends on`,
      ariaLabel: `Goal graph`,
      summary: `{roles} roles, {files} files, {methods} methods, {interactions} interactions`,
      verified: `verified`,
      mismatch: `mismatch`,
      not_started: `not started`,
    }
    const ZH = {
      title: `目标图`,
      noGraph: `此结果不包含目标图`,
      running: `运行中`,
      preparing: `准备中`,
      roles: `角色`,
      files: `文件`,
      methods: `方法`,
      interactions: `交互`,
      create: `新建`,
      modify: `修改`,
      delete: `删除`,
      legend: `实线：载体 / 声明 / 实现 · 虚线：依赖`,
      ariaLabel: `目标图`,
      summary: `{roles} 个角色，{files} 个文件，{methods} 个方法，{interactions} 个交互`,
      verified: `已验证`,
      mismatch: `不一致`,
      not_started: `未开始`,
    }
    const fallbackT = key => EN[key] ?? key

    const COLUMN_WIDTH = 156
    const COLUMN_GAP = 22
    const MARGIN = 12
    const NODE_GAP = 12
    const TITLE_LINE = 14
    const SUB_LINE = 12
    const NODE_PADDING = 8
    const MAX_TITLE_CHARS = 22
    const MAX_SUB_CHARS = 26
    const CHANGE_FILL = { create: `#d7f5dd`, modify: `#fff4d6`, delete: `#ffd7d5` }
    const CHANGE_STROKE = { create: `#1a7f37`, modify: `#9a6700`, delete: `#cf222e` }

    function escapeXml(value) {
      return String(value ?? ``)
        .replace(/&/g, `&amp;`)
        .replace(/</g, `&lt;`)
        .replace(/>/g, `&gt;`)
        .replace(/"/g, `&quot;`)
        .replace(/'/g, `&#39;`)
    }

    function charWidth(char) {
      const code = char.codePointAt(0)
      if (code === undefined) return 1
      return code >= 0x1100 && (
        code <= 0x115f ||
        (code >= 0x2e80 && code <= 0xa4cf) ||
        (code >= 0xac00 && code <= 0xd7a3) ||
        (code >= 0xf900 && code <= 0xfaff) ||
        (code >= 0xfe30 && code <= 0xfe4f) ||
        (code >= 0xff00 && code <= 0xff60) ||
        (code >= 0xffe0 && code <= 0xffe6) ||
        (code >= 0x20000 && code <= 0x3fffd)
      ) ? 2 : 1
    }

    function textWidth(text) {
      let width = 0
      for (const char of text) width += charWidth(char)
      return width
    }

    function sliceByWidth(word, limit) {
      const pieces = []
      let current = ``
      let width = 0
      for (const char of word) {
        const next = charWidth(char)
        if (width + next > limit && current !== ``) {
          pieces.push(current)
          current = ``
          width = 0
        }
        current += char
        width += next
      }
      if (current !== ``) pieces.push(current)
      return pieces
    }

    function wrap(text, limit) {
      const words = String(text ?? ``).split(/\s+/).filter(word => word !== ``)
      if (words.length === 0) return [``]
      const lines = []
      let current = ``
      const push = () => {
        if (current !== ``) lines.push(current)
        current = ``
      }
      for (const word of words) {
        if (textWidth(word) > limit) {
          push()
          for (const piece of sliceByWidth(word, limit)) lines.push(piece)
          continue
        }
        const candidate = current === `` ? word : `${current} ${word}`
        if (textWidth(candidate) <= limit) current = candidate
        else {
          push()
          current = word
        }
      }
      push()
      return lines
    }

    function labelsFor(kind, entity) {
      if (kind === `role`) {
        return { title: wrap(entity.name, MAX_TITLE_CHARS), sub: wrap(entity.responsibility ?? ``, MAX_SUB_CHARS) }
      }
      if (kind === `file`) {
        return { title: wrap(entity.path, MAX_TITLE_CHARS), sub: wrap(entity.change ?? `modify`, MAX_SUB_CHARS) }
      }
      if (kind === `method`) {
        const carrier = entity.carrier === undefined ? `` : `${entity.carrier}.`
        return {
          title: wrap(`${carrier}${entity.name}()`, MAX_TITLE_CHARS),
          sub: wrap(`${entity.input ?? `?`} -> ${entity.output ?? `?`}`, MAX_SUB_CHARS),
        }
      }
      return { title: wrap(entity.name, MAX_TITLE_CHARS), sub: wrap(entity.data ?? ``, MAX_SUB_CHARS) }
    }

    /**
     * Render one goal graph as a compact SVG sized for the conversation column.
     * @param {object} graph Canonical graph from presentationMeta.
     * @returns {string} SVG markup.
     */
    function renderInlineSvg(graph, t = fallbackT) {
      const columns = [
        { key: `role`, title: t(`roles`), items: graph.roles ?? [] },
        { key: `file`, title: t(`files`), items: graph.files ?? [] },
        { key: `method`, title: t(`methods`), items: graph.methods ?? [] },
        { key: `interaction`, title: t(`interactions`), items: graph.interactions ?? [] },
      ]
      const requirement = wrap(graph.requirement ?? ``, 90)
      const nodeTop = 20 + (requirement.length - 1) * 16 + 34
      const boxes = new Map()
      const columnX = index => MARGIN + index * (COLUMN_WIDTH + COLUMN_GAP)
      let maxBottom = nodeTop
      for (const [index, column] of columns.entries()) {
        let y = nodeTop
        for (const item of column.items) {
          const labels = labelsFor(column.key, item)
          const box = {
            ...labels,
            x: columnX(index),
            y,
            width: COLUMN_WIDTH,
            height: NODE_PADDING * 2 + labels.title.length * TITLE_LINE + labels.sub.length * SUB_LINE,
            kind: column.key,
            id: item.id,
            change: column.key === `file` ? (item.change ?? `modify`) : undefined,
          }
          boxes.set(`${column.key}:${item.id}`, box)
          y += box.height + NODE_GAP
        }
        maxBottom = Math.max(maxBottom, y - NODE_GAP)
      }
      const legendTop = maxBottom + 18
      const width = MARGIN * 2 + columns.length * COLUMN_WIDTH + (columns.length - 1) * COLUMN_GAP
      const height = legendTop + 30
      const labelColor = `var(--dsw-alias-label-secondary, #57606a)`
      const titleColor = `var(--dsw-alias-label-primary, #1f2328)`
      const borderColor = `var(--dsw-alias-border-secondary, #d0d7de)`
      const surface = `var(--dsw-alias-bg-secondary, #f6f8fa)`
      const lines = [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(t(`ariaLabel`))}" style="width:100%;height:auto;display:block">`,
        `<defs><marker id="code-map-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${labelColor}"/></marker></defs>`,
        `<rect x="0" y="0" width="${width}" height="${height}" fill="none"/>`,
      ]
      let requirementY = 16
      for (const line of requirement) {
        lines.push(`<text x="${MARGIN}" y="${requirementY}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="11" font-weight="600" fill="${titleColor}">${escapeXml(line)}</text>`)
        requirementY += 16
      }
      for (const [index, column] of columns.entries()) {
        lines.push(`<text x="${columnX(index)}" y="${nodeTop - 10}" font-family="system-ui, sans-serif" font-size="8.5" font-weight="700" letter-spacing="0.06em" fill="${labelColor}">${escapeXml(column.title.toUpperCase())}</text>`)
      }
      for (const box of boxes.values()) {
        const fill = box.change === undefined ? surface : (CHANGE_FILL[box.change] ?? CHANGE_FILL.modify)
        const stroke = box.change === undefined ? borderColor : (CHANGE_STROKE[box.change] ?? CHANGE_STROKE.modify)
        lines.push(`<g><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`)
        let textY = box.y + NODE_PADDING + 9
        for (const line of box.title) {
          lines.push(`<text x="${box.x + NODE_PADDING}" y="${textY}" font-family="system-ui, -apple-system, sans-serif" font-size="9.5" font-weight="600" fill="${titleColor}">${escapeXml(line)}</text>`)
          textY += TITLE_LINE
        }
        for (const line of box.sub) {
          lines.push(`<text x="${box.x + NODE_PADDING}" y="${textY}" font-family="ui-monospace, Consolas, monospace" font-size="8.5" fill="${labelColor}">${escapeXml(line)}</text>`)
          textY += SUB_LINE
        }
        lines.push(`</g>`)
      }
      const anchor = (kind, id, side) => {
        const box = boxes.get(`${kind}:${id}`)
        if (box === undefined) return undefined
        if (side === `left`) return { x: box.x, y: box.y + box.height / 2 }
        return { x: box.x + box.width, y: box.y + box.height / 2 }
      }
      const edge = (fromKind, fromId, toKind, toId) => {
        const from = anchor(fromKind, fromId, `right`)
        const to = anchor(toKind, toId, `left`)
        if (from === undefined || to === undefined) return
        const middle = (from.x + to.x) / 2
        lines.push(`<path d="M ${from.x} ${from.y} C ${middle} ${from.y}, ${middle} ${to.y}, ${to.x} ${to.y}" fill="none" stroke="${labelColor}" stroke-width="1" marker-end="url(#code-map-arrow)"/>`)
      }
      for (const role of graph.roles ?? []) {
        if (role.carrier?.fileId !== undefined) edge(`role`, role.id, `file`, role.carrier.fileId)
      }
      for (const method of graph.methods ?? []) {
        edge(`file`, method.fileId, `method`, method.id)
        if (method.implements !== undefined) edge(`method`, method.id, `interaction`, method.implements)
      }
      let dependencyIndex = 0
      for (const file of graph.files ?? []) {
        for (const dependency of file.dependsOn ?? []) {
          const from = anchor(`file`, file.id, `right`)
          const to = anchor(`file`, dependency, `right`)
          if (from === undefined || to === undefined) continue
          const lane = from.x + 8 + (dependencyIndex++ % 3) * 5
          lines.push(`<path d="M ${from.x} ${from.y} H ${lane} V ${to.y} H ${to.x}" fill="none" stroke="${labelColor}" stroke-width="1" stroke-dasharray="4 3" marker-end="url(#code-map-arrow)"/>`)
        }
      }
      let legendX = MARGIN
      for (const change of [`create`, `modify`, `delete`]) {
        lines.push(`<rect x="${legendX}" y="${legendTop}" width="9" height="9" rx="2" fill="${CHANGE_FILL[change]}" stroke="${CHANGE_STROKE[change]}"/>`)
        lines.push(`<text x="${legendX + 13}" y="${legendTop + 8}" font-family="system-ui, sans-serif" font-size="8.5" fill="${labelColor}">${escapeXml(t(change))}</text>`)
        legendX += 62
      }
      lines.push(`<text x="${legendX}" y="${legendTop + 8}" font-family="system-ui, sans-serif" font-size="8.5" fill="${labelColor}">${escapeXml(t(`legend`))}</text>`)
      lines.push(`</svg>`)
      return lines.join(``)
    }

    function resultText(block) {
      if (block === undefined || block === null || !Array.isArray(block.content)) return ``
      return block.content
        .filter(item => item !== null && typeof item === `object` && item.type === `text`)
        .map(item => String(item.text ?? ``))
        .join(`\n`)
    }

    function summaryOf(graph, t = fallbackT) {
      if (graph === undefined || graph === null) return ``
      return String(t(`summary`))
        .replace(`{roles}`, String((graph.roles ?? []).length))
        .replace(`{files}`, String((graph.files ?? []).length))
        .replace(`{methods}`, String((graph.methods ?? []).length))
        .replace(`{interactions}`, String((graph.interactions ?? []).length))
    }

    const VERDICT_COLOR = { verified: `#1a7f37`, mismatch: `#cf222e`, not_started: `#9a6700` }

    /**
     * Read a verify verdict from the result text, if this result carries one.
     * @param {string} text Result text.
     * @returns {{status: string, color: string} | undefined} Verdict.
     */
    function verdictOf(text) {
      const match = /^Goal graph verify: (verified|mismatch|not_started)$/m.exec(text)
      if (match === null) return undefined
      return { status: match[1], color: VERDICT_COLOR[match[1]] ?? `#57606a` }
    }

    const cardStyle = {
      border: `1px solid var(--dsw-alias-border-secondary, #d0d7de)`,
      borderRadius: 10,
      padding: `10px 12px`,
      margin: `6px 0`,
      background: `var(--dsw-alias-bg-primary, transparent)`,
    }
    const headStyle = {
      display: `flex`,
      alignItems: `baseline`,
      justifyContent: `space-between`,
      gap: 12,
      marginBottom: 6,
      fontFamily: `system-ui, -apple-system, 'Segoe UI', sans-serif`,
      fontSize: 12,
      color: `var(--dsw-alias-label-secondary, #57606a)`,
    }
    const titleStyle = { fontWeight: 600, color: `var(--dsw-alias-label-primary, #1f2328)` }

    /**
     * Inline card for one `goal_graph` call.
     * @param {object} props Tool view props.
     * @returns {object} React element.
     */
    function GoalGraphRow(props) {
      const phase = props.phase
      const block = props.block
      const t = typeof props.t === `function` ? props.t : fallbackT
      const meta = phase === `result` && block !== null && block !== undefined ? block.meta : undefined
      const graph = meta !== null && typeof meta === `object` && meta.graph !== null && typeof meta.graph === `object` ? meta.graph : undefined
      const status = graph !== undefined
        ? summaryOf(graph, t)
        : phase === `result`
          ? t(`noGraph`)
          : phase === `start` ? t(`running`) : t(`preparing`)
      const verdict = phase === `result` ? verdictOf(resultText(block)) : undefined
      const children = [
        h(`div`, { key: `head`, style: headStyle }, [
          h(`span`, { key: `title`, style: titleStyle }, t(`title`)),
          verdict !== undefined
            ? h(`span`, { key: `verdict`, style: { color: verdict.color, fontWeight: 600 } }, t(verdict.status))
            : null,
          h(`span`, { key: `status` }, status),
        ]),
      ]
      if (graph !== undefined) {
        children.push(h(`div`, {
          key: `svg`,
          style: { overflowX: `auto` },
          dangerouslySetInnerHTML: { __html: renderInlineSvg(graph, t) },
        }))
      } else if (phase === `result`) {
        const text = resultText(block)
        if (text !== ``) {
          children.push(h(`pre`, {
            key: `text`,
            style: {
              margin: 0,
              fontFamily: `ui-monospace, Consolas, monospace`,
              fontSize: 12,
              whiteSpace: `pre-wrap`,
              overflowWrap: `anywhere`,
              maxHeight: 260,
              overflow: `auto`,
            },
          }, text))
        }
      }
      return h(`div`, { style: cardStyle, 'data-tool': `goal_graph` }, children)
    }

    GoalGraphRow.displayName = `GoalGraphRow`

    /**
     * Register the goal_graph tool view.
     * @param {object} ctx Client root context.
     */
    function apply(ctx) {
      const locale = typeof ctx.get === `function` ? ctx.get(`locale`) : undefined
      let t = fallbackT
      if (locale !== undefined && locale !== null) {
        if (typeof ctx.effect === `function`) {
          ctx.effect(() => locale.register(NS, `en`, EN), `code-map: en dictionary`)
          ctx.effect(() => locale.register(NS, `zh`, ZH), `code-map: zh dictionary`)
        }
        t = locale.bind(NS)
      }
      ctx.slots.inject(`tool.call.toolview`, () => ctx.slots.register({
        name: `tool.call.toolview`,
        key: `goal_graph`,
        locale: NS,
        inject: () => ({ t }),
      }, GoalGraphRow))
    }

    exports.apply = apply
    exports.inject = [`slots`]
    exports.name = `code-map-goal-graph`
    exports.GoalGraphRow = GoalGraphRow
    exports.renderInlineSvg = renderInlineSvg
    exports.EN = EN
    exports.ZH = ZH
    return module.exports
  },
})
