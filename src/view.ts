/**
 * Pure view-model helpers: formatting and subagent tree flattening.
 */

export function formatTokens(value: number): string {
  const tokens = Math.max(0, Math.round(value))
  if (tokens < 1000) return String(tokens)
  if (tokens < 1_000_000) {
    const scaled = tokens / 1000
    return `${scaled < 10 ? scaled.toFixed(1) : Math.round(scaled)}k`
  }
  const scaled = tokens / 1_000_000
  return `${scaled < 10 ? scaled.toFixed(2) : scaled.toFixed(1)}M`
}

export function formatCost(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "$0"
  return value < 0.01 ? `$${value.toFixed(3)}` : `$${value.toFixed(2)}`
}

export function formatAge(ms: number, now: number): string {
  const elapsed = Math.max(0, now - ms)
  const seconds = Math.floor(elapsed / 1000)
  if (seconds < 5) return "now"
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, "0")}`
}

/** Truncates to `width` display cells, appending an ellipsis when it cuts. */
export function truncate(text: string, width: number): string {
  if (width <= 0) return ""
  const chars = Array.from(text)
  if (chars.length <= width) return text
  if (width === 1) return "…"
  return `${chars.slice(0, width - 1).join("")}…`
}

export function padEnd(text: string, width: number): string {
  const chars = Array.from(text)
  if (chars.length >= width) return chars.slice(0, width).join("")
  return text + " ".repeat(width - chars.length)
}

/** Full details for one subagent, rendered like the main card body. */
export interface SubVM {
  readonly path: string
  readonly model: string
  readonly agent: string
  readonly ctxLabel: string
  readonly ctxRatio: number | null
  readonly tokensLabel: string
  readonly costLabel: string
  readonly ageLabel: string
}

export interface TreeNode {
  readonly id: string
  readonly title: string
  readonly detail: string
  readonly status: "running" | "idle"
  readonly children: readonly TreeNode[]
  readonly sub?: SubVM
  readonly attention?: AttentionKind
}

/**
 * Why a session needs the user: the four moments OpenCode raises a toast for.
 * A permission request and a question form block the agent, an error wants a
 * look, and an unread reply is simply waiting to be read.
 */
export type AttentionKind = "permission" | "question" | "error" | "unread"

export interface TreeLine {
  readonly id: string
  readonly connector: string
  readonly title: string
  readonly detail: string
  readonly status: "running" | "idle"
  /** Detail block contents; drawn when the dashboard has details expanded. */
  readonly sub?: SubVM
  /** Decorates this subagent's header line when it (or a child) needs you. */
  readonly attention?: AttentionKind
  // The keyboard selection rests on this subagent row.
  readonly selected?: boolean
  /**
   * Per-row expand override for this subagent's detail block: space toggles one
   * row without touching the global setting. Undefined follows the global flag.
   */
  readonly expanded?: boolean
}

/** A card that can own an open session tab, as listed by the dashboard roots. */
export interface CloseTargetCard {
  readonly id: string
  /** The open tab backing this card; absent for `a`-mode extra sessions. */
  readonly tab?: unknown
}

/**
 * The session whose tab `d`/`delete` closes: the selected card's session, and
 * only when that card is a root card backed by an open tab. A selected subagent
 * row (`row >= 0`), a card without a tab, or an out-of-range selection yields
 * undefined, so the caller closes nothing.
 */
export function resolveCloseTarget(
  cards: readonly CloseTargetCard[],
  selection: { readonly card: number; readonly row: number },
): string | undefined {
  if (selection.row !== -1) return undefined
  const card = cards[selection.card]
  if (!card || !card.tab) return undefined
  return card.id
}

/**
 * The part of an open session tab the exit helpers read. The host's tab list
 * carries more (title, busy, unread), but only the id and the routed tab decide
 * where leaving the dashboard lands.
 */
export interface TabState {
  readonly sessionID: string
  /** The host currently routes to this tab. */
  readonly active?: boolean
}

/**
 * True when closing `target` leaves no tab open. Call it with the list as it is
 * after the close: the target already dropped with nothing else open, a stale
 * list still holding only the target, or an empty list all mean the dashboard
 * has nowhere left to go but home.
 */
export function isEmptyAfterClose(tabs: readonly TabState[], target: string): boolean {
  return !tabs.some((tab) => tab.sessionID !== target)
}

/**
 * Where leaving the dashboard goes: the tab the user came from while it is
 * still open, else the active tab, else the first open tab; undefined means the
 * host's new-session page, which is the only sane landing with no tabs left.
 * A closed previous tab never wins - the host would re-open its tab.
 */
export function resolveExitTarget(previous: string | undefined, tabs: readonly TabState[]): string | undefined {
  if (previous !== undefined && tabs.some((tab) => tab.sessionID === previous)) return previous
  return tabs.find((tab) => tab.active)?.sessionID ?? tabs[0]?.sessionID
}

/**
 * The part of a session the family walk needs. The host store only holds the
 * sessions it has loaded itself (open tabs, plus their direct children at most),
 * so a subagent family has to be pulled in parent by parent.
 */
export interface FamilySession {
  readonly id: string
  readonly parentID?: string | undefined
}

/**
 * Sessions still missing from the dashboard: every visible root first, then any
 * loaded session whose parent was already walked. Walking a session fetches its
 * children, so a later call returns them; `walked` is the caller's record of
 * what has been fetched and keeps the walk finite.
 */
export function familyBatch(
  roots: readonly string[],
  sessions: readonly FamilySession[],
  walked: ReadonlySet<string>,
): string[] {
  const pending = new Set<string>()
  for (const id of roots) if (!walked.has(id)) pending.add(id)
  const visible = new Set(roots)
  for (const session of sessions) {
    if (walked.has(session.id)) continue
    const parentID = session.parentID
    if (parentID ? walked.has(parentID) : visible.has(session.id)) pending.add(session.id)
  }
  return [...pending]
}

/** Flattens a subagent tree into indented lines with box-drawing connectors. */
export function flattenTree(nodes: readonly TreeNode[], depth = 0, prefix = ""): TreeLine[] {
  const lines: TreeLine[] = []
  nodes.forEach((node, index) => {
    const last = index === nodes.length - 1
    const connector = depth === 0 ? (last ? "└─ " : "├─ ") : `${prefix}${last ? "└─ " : "├─ "}`
    lines.push({
      id: node.id,
      connector,
      title: node.title,
      detail: node.detail,
      status: node.status,
      sub: node.sub,
      attention: node.attention,
    })
    const childPrefix = depth === 0 ? (last ? "   " : "│  ") : `${prefix}${last ? "   " : "│  "}`
    if (node.children.length) lines.push(...flattenTree(node.children, depth + 1, childPrefix))
  })
  return lines
}
