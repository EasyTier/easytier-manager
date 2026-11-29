// 移除挂起拦截器并验证轮询恢复
;async (page) => {
  await page.evaluate(() => {
    if (window.__KM_RELEASE_ALL) window.__KM_RELEASE_ALL()
  })
  await page.waitForTimeout(3500)
  // 再放行一次（轮询又挂起了新调用）
  await page.evaluate(() => {
    if (window.__KM_RELEASE_ALL) window.__KM_RELEASE_ALL()
  })
  // 让在途的 refreshAll 完成
  await page.waitForTimeout(3500)
  const st1 = await page.evaluate(() => {
    const app = document.querySelector('#app').__vue_app__
    const seen = new Set()
    let target = null
    function walkV(v, d) {
      if (!v || d > 50) return
      if (v.component) probe(v.component)
      if (Array.isArray(v.children)) v.children.forEach((c) => walkV(c, d + 1))
      else if (v.children && typeof v.children === 'object') {
        Object.values(v.children).forEach((c) => walkV(c, d + 1))
      }
    }
    function probe(inst) {
      if (!inst || seen.has(inst.uid)) return
      seen.add(inst.uid)
      const n = inst.type && (inst.type.name || inst.type.__name)
      if (n === 'NetworkOverview') {
        target = inst
        return
      }
      if (inst.subTree) walkV(inst.subTree, 0)
    }
    probe(app._instance)
    const s2 = target ? target.setupState || {} : {}
    return {
      overviewActive: s2.overviewActive,
      manual: s2.manualRefreshing,
      silent: s2.silentRefreshing,
      hangQueue: window.__KM_HANG_QUEUE ? window.__KM_HANG_QUEUE.length : -1
    }
  })
  const p1 = await page.evaluate(() => window.__KM_CALLS.cli.length)
  await page.waitForTimeout(7000)
  const p2 = await page.evaluate(() => window.__KM_CALLS.cli.length)
  return JSON.stringify({ st1, p1, p2, pollingResumed: p2 > p1 })
}
