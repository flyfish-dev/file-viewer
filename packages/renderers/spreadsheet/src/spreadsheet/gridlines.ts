import type { BorderConfigValue } from 'e-virt-table/dist/lib/BorderStyle'

interface GridCell {
  cellType: string
  type: string
  colIndex: number
  drawContainer(): void
  drawHorizontalBorder(): void
}

interface GridBody {
  renderRows: { cells: GridCell[] }[]
  draw(): void
}

/**
 * e-virt-table has a table-wide BORDER option, but Excel's showGridLines
 * applies only to the data area. Suppress its default paint for data cells,
 * leaving row/column headers, selection and the renderer's authored borders
 * unchanged. Keep the bridge instance-local, including frozen-row cells.
 */
export function installSheetGridlines(table: unknown, showGridLines: () => boolean) {
  const { body, ctx } = table as {
    body?: GridBody
    ctx?: { config: { BORDER: BorderConfigValue } }
  }
  if (!body || !ctx || typeof body.draw !== 'function') return

  const wrapped = new WeakSet<GridCell>()
  const draw = body.draw.bind(body)
  let hideGrid = false
  body.draw = () => {
    const previousVisibility = hideGrid
    hideGrid = !showGridLines()
    try {
      if (hideGrid) {
        // Virtual scrolling and the frozen-row bridge can create new cells on
        // each update. Wrap each live cell at most once; never patch prototypes.
        for (const row of body.renderRows) {
          for (const cell of row.cells) {
            if (cell.cellType !== 'body' || cell.colIndex === 0 ||
                cell.type === 'index' || cell.type === 'index-selection' ||
                wrapped.has(cell)) continue
            const container = cell.drawContainer.bind(cell)
            const horizontal = cell.drawHorizontalBorder.bind(cell)
            cell.drawContainer = () => {
              if (!hideGrid) return container()
              const previous = ctx.config.BORDER
              ctx.config.BORDER = 'none'
              try {
                container()
              } finally {
                ctx.config.BORDER = previous
              }
            }
            cell.drawHorizontalBorder = () => {
              if (!hideGrid) horizontal()
            }
            wrapped.add(cell)
          }
        }
      }
      draw()
    } finally {
      hideGrid = previousVisibility
    }
  }
}
