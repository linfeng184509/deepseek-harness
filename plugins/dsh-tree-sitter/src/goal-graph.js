function refKey(value) {
  if (typeof value === 'string') return value
  if (value !== null && typeof value === 'object') return value.id ?? value.name
  return undefined
}

function label(value) {
  return String(value ?? '')
    .replace(/"/g, "'")
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '/')
    .slice(0, 120)
}

/** Render the goal graph as Mermaid for chat, documents, or a quick visual check. */
export function buildGoalGraphMermaid(plan) {
  const roles = Array.isArray(plan.roles) ? plan.roles : []
  const interactions = Array.isArray(plan.interactions) ? plan.interactions : []
  const files = Array.isArray(plan.files) ? plan.files : []
  const dataStructures = Array.isArray(plan.dataStructures) ? plan.dataStructures : []
  const dataNames = new Map(dataStructures.map(item => [refKey(item), item.name ?? item.id]))
  const roleIds = new Map(roles.map((role, index) => [refKey(role), `role_${index}`]))
  const lines = ['flowchart LR']
  for (const [index, role] of roles.entries()) {
    lines.push(`  role_${index}["${label(role.name ?? role.id)}"]`)
  }
  for (const interaction of interactions) {
    const from = roleIds.get(refKey(interaction.from)) ?? 'unknown_from'
    const to = roleIds.get(refKey(interaction.to)) ?? 'unknown_to'
    const data = (interaction.dataStructures ?? []).map(item => dataNames.get(refKey(item)) ?? refKey(item)).filter(Boolean).join(', ')
    const text = `${interaction.name ?? interaction.id}${data === '' ? '' : `<br/>${data}`}`
    lines.push(`  ${from} -->|"${label(text)}"| ${to}`)
  }
  for (const [fileIndex, file] of files.entries()) {
    const carriers = Array.isArray(file.carriers) ? file.carriers : []
    if (carriers.length === 0) continue
    lines.push(`  file_${fileIndex}["${label(`${file.change ?? ''} ${file.path ?? ''}`)}"]`)
    for (const [carrierIndex, carrier] of carriers.entries()) {
      const methods = (file.methods ?? [])
        .filter(method => refKey(method.carrier) === refKey(carrier))
        .map(method => method.name)
        .filter(Boolean)
        .join(', ')
      const text = `${carrier.kind ?? 'carrier'} ${carrier.name ?? ''}${methods === '' ? '' : `<br/>${methods}`}`
      lines.push(`  carrier_${fileIndex}_${carrierIndex}["${label(text)}"]`)
      lines.push(`  file_${fileIndex} -.-> carrier_${fileIndex}_${carrierIndex}`)
      const roleId = roleIds.get(refKey(carrier.role))
      if (roleId !== undefined) lines.push(`  ${roleId} -.->|"carrier"| carrier_${fileIndex}_${carrierIndex}`)
    }
  }
  return lines.join('\n')
}
