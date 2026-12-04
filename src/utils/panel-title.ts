// Aliases are display text; never render administrator-supplied HTML.
export const plainPanelTitle = (value?: string | null) => String(value || '')
  .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
  .replace(/<[^>]*>/g, '')
  .trim()
