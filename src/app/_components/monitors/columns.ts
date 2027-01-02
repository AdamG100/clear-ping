/**
 * The columns of the monitors table, drawn as a grid so that its header, its
 * rows and a group's header all line up from one template.
 *
 * The room is the page's, not the screen's (the `main` container, see
 * pane-layout.ts): narrow, a row is its checkbox, the monitor, its status and
 * its menu; with room, the day's uptime joins them; with more, the day's
 * response, how often it is measured and when it was last measured. A monitor
 * with no response of its own has what it is about in those two cells instead:
 * the days left and the date, or how long the run took.
 */
export const ROW_GRID =
  'grid items-center gap-x-3 px-3 grid-cols-[1.5rem_minmax(0,1fr)_auto_2rem] ' +
  '@2xl/main:grid-cols-[1.5rem_minmax(0,1fr)_6.75rem_6.75rem_2rem] ' +
  '@4xl/main:grid-cols-[1.5rem_minmax(0,1fr)_6.75rem_6.75rem_8rem_4rem_6rem_2rem]'

/** The cells that are only there once the page has room for them. */
export const SHOW_FROM_2XL = 'hidden @2xl/main:block'
export const SHOW_FROM_4XL = 'hidden @4xl/main:block'
