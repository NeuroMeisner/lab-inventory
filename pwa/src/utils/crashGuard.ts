const PANEL_ID = 'lab-crash-panel'
const IGNORE = [/ResizeObserver loop/i]

interface Report { title: string; detail: string }

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string))

function ensurePanel(): HTMLElement {
  let el = document.getElementById(PANEL_ID)
  if (el) return el
  el = document.createElement('div')
  el.id = PANEL_ID
  el.setAttribute('role', 'alertdialog')
  el.style.cssText = [
    'position:fixed', 'inset:0', 'z-index:2147483647', 'display:flex',
    'align-items:center', 'justify-content:center', 'padding:16px',
    'background:radial-gradient(900px 500px at 20% -10%, rgba(173,20,87,.35), transparent 60%), rgba(10,14,32,.86)',
    'backdrop-filter:blur(6px)', 'font-family:"Helvetica Neue",Arial,sans-serif',
  ].join(';')
  document.body.appendChild(el)
  return el
}

function render({ title, detail }: Report) {
  const panel = ensurePanel()
  panel.innerHTML = `
<style>
#${PANEL_ID} .cg-card{width:100%;max-width:680px;max-height:88vh;display:flex;flex-direction:column;
  background:#fff;color:#0b1220;border-radius:16px;overflow:hidden;
  box-shadow:0 24px 64px rgba(0,0,0,.45);border:1px solid rgba(11,18,32,.12)}
#${PANEL_ID} .cg-head{padding:16px 20px;color:#fff;
  background:linear-gradient(135deg,#1a237e 0%,#4527a0 50%,#ad1457 100%)}
#${PANEL_ID} .cg-head h2{margin:0;font-size:17px;font-weight:800;letter-spacing:.2px}
#${PANEL_ID} .cg-head p{margin:4px 0 0;font-size:12.5px;opacity:.9}
#${PANEL_ID} .cg-body{padding:16px 20px;overflow:auto;flex:1;min-height:0;
  scrollbar-width:thin;scrollbar-color:rgba(69,39,160,.45) rgba(69,39,160,.08)}
#${PANEL_ID} .cg-body::-webkit-scrollbar{width:10px}
#${PANEL_ID} .cg-body::-webkit-scrollbar-track{background:rgba(69,39,160,.08)}
#${PANEL_ID} .cg-body::-webkit-scrollbar-thumb{background:rgba(69,39,160,.45);border-radius:8px;
  border:2px solid transparent;background-clip:content-box}
#${PANEL_ID} .cg-body::-webkit-scrollbar-thumb:hover{background:rgba(69,39,160,.7)}
#${PANEL_ID} pre{margin:0;padding:12px;border-radius:10px;background:#f4f5fa;border:1px solid #e2e4ef;
  font-family:"SFMono-Regular",Consolas,monospace;font-size:12px;line-height:1.55;
  white-space:pre-wrap;word-break:break-word;color:#263238}
#${PANEL_ID} .cg-meta{margin:0 0 10px;font-size:12px;color:#546e7a}
#${PANEL_ID} .cg-foot{display:flex;gap:8px;flex-wrap:wrap;padding:14px 20px;border-top:1px solid #e2e4ef;background:#fafbff}
#${PANEL_ID} button{font:inherit;font-weight:700;font-size:14px;padding:10px 16px;border-radius:10px;
  border:1px solid transparent;cursor:pointer;transition:transform .1s ease,box-shadow .15s ease}
#${PANEL_ID} button:active{transform:scale(.97)}
#${PANEL_ID} .cg-primary{background:#4527a0;color:#fff}
#${PANEL_ID} .cg-primary:hover{box-shadow:0 6px 18px rgba(69,39,160,.35)}
#${PANEL_ID} .cg-ghost{background:#fff;color:#37474f;border-color:#cfd3e3}
#${PANEL_ID} .cg-ghost:hover{background:#f1f2f9}
#${PANEL_ID} .cg-danger{background:#fff;color:#ad1457;border-color:#f3c2d6}
</style>
<div class="cg-card">
  <div class="cg-head">
    <h2>${esc(title)}</h2>
    <p>Data on the server is untouched. Copy the details below and send them to the administrator.</p>
  </div>
  <div class="cg-body">
    <p class="cg-meta">${esc(new Date().toLocaleString('en-GB'))} · ${esc(location.pathname)} · build ${esc(import.meta.env.MODE)}</p>
    <pre id="cg-detail">${esc(detail)}</pre>
  </div>
  <div class="cg-foot">
    <button class="cg-primary" id="cg-reload">Reload app</button>
    <button class="cg-ghost" id="cg-copy">Copy details</button>
    <button class="cg-danger" id="cg-home">Go to login</button>
    <button class="cg-ghost" id="cg-close">Dismiss</button>
  </div>
</div>`

  panel.querySelector<HTMLButtonElement>('#cg-reload')!.onclick = () => location.reload()
  panel.querySelector<HTMLButtonElement>('#cg-close')!.onclick = () => panel.remove()
  panel.querySelector<HTMLButtonElement>('#cg-home')!.onclick = () => { location.href = '/login' }
  panel.querySelector<HTMLButtonElement>('#cg-copy')!.onclick = async (e) => {
    const btn = e.currentTarget as HTMLButtonElement
    try {
      await navigator.clipboard.writeText(`${title}\n\n${detail}`)
      btn.textContent = 'Copied'
    } catch {
      btn.textContent = 'Select the text manually'
    }
    window.setTimeout(() => { btn.textContent = 'Copy details' }, 2200)
  }
}

export function reportCrash(title: string, detail: string) {
  render({ title, detail })
}

export function installCrashGuard() {
  const seen = new Set<string>()

  const show = (title: string, detail: string) => {
    if (IGNORE.some((re) => re.test(detail))) return
    const key = `${title}|${detail.slice(0, 400)}`
    if (seen.has(key)) return
    seen.add(key)
    render({ title, detail })
  }

  window.addEventListener('error', (event) => {
    const target = event.target as HTMLElement | null
    if (target && target !== (window as unknown as HTMLElement) && 'tagName' in target) {
      const tag = target.tagName.toLowerCase()
      if (tag === 'script' || tag === 'link') {
        const url = (target as HTMLScriptElement).src || (target as HTMLLinkElement).href || '(unknown)'
        show('Failed to load an application asset', `${tag.toUpperCase()} ${url}\n\nThe build may be incomplete or the server is unreachable.`)
        return
      }
    }
    const err = (event as ErrorEvent).error
    show(
      'Application error',
      [
        (event as ErrorEvent).message || String(err ?? 'Unknown error'),
        err?.stack ?? '',
        `at ${(event as ErrorEvent).filename ?? '?'}:${(event as ErrorEvent).lineno ?? 0}:${(event as ErrorEvent).colno ?? 0}`,
      ].filter(Boolean).join('\n\n'),
    )
  }, true)

  window.addEventListener('unhandledrejection', (event) => {
    const reason = (event as PromiseRejectionEvent).reason
    show(
      'Unhandled promise rejection',
      [
        reason?.message ?? String(reason ?? 'Unknown rejection'),
        reason?.stack ?? '',
      ].filter(Boolean).join('\n\n'),
    )
  })
}