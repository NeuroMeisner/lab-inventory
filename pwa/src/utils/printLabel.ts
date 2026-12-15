/** Печать через скрытый iframe — без всплывающих окон и блокировщиков. */
export function printHtml(doc: string): void {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0'
  document.body.appendChild(frame)

  const win = frame.contentWindow
  if (!win) { frame.remove(); return }

  win.document.open()
  win.document.write(doc)
  win.document.close()

  const fire = () => {
    window.setTimeout(() => {
      try { win.focus(); win.print() } catch { /* печать отменена */ }
      window.setTimeout(() => frame.remove(), 1500)
    }, 250)
  }

  if (win.document.readyState === 'complete') fire()
  else frame.onload = fire
}