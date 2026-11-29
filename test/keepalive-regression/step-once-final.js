// 步骤6（终版）：默认隐藏标签（tagsView=false）下首次进入总览的加载次数统计。
// 干净 reload：从工作台 -> 总览，统计首轮窗口内 CLI 调用与 listRunning 次数。
;async (page) => {
  await page.reload()
  await page.waitForSelector('#app .v-content-wrap', { timeout: 30000 })
  // 初始路由是 /（工作台）
  await page.waitForFunction(() => location.hash === '#/', { timeout: 10000 })
  // 等工作台稳定（无轮询）
  await page.waitForTimeout(2000)
  const base = await page.evaluate(() => ({
    cli: window.__KM_CALLS.cli.length,
    listRunning: window.__KM_CALLS.listRunningCount
  }))
  // 首次进入总览
  await page.evaluate(() => {
    let t = null
    document.querySelectorAll('p').forEach((p) => {
      if (p.textContent === '运行总览') t = p
    })
    if (t) t.click()
  })
  await page.waitForFunction(() => location.hash === '#/overview', { timeout: 5000 })
  // 首轮刷新：refreshAll 立即执行（1 listRunning + 2 route + 2x(node+peer) = 6 CLI），
  // 之后 scheduleNext 3s 后第二轮。窗口取 2.2s 避免跨入第二轮。
  await page.waitForTimeout(2200)
  const after = await page.evaluate(() => ({
    cli: window.__KM_CALLS.cli.length,
    listRunning: window.__KM_CALLS.listRunningCount
  }))
  const cliDelta = after.cli - base.cli
  const listDelta = after.listRunning - base.listRunning
  // 期望：1 次进程枚举、6 次 CLI（2 route + 2 node + 2 peer），无重复加载
  const firstLoadExact = listDelta === 1 && cliDelta === 6
  // 再看 tagsView 状态（appStore.tagsView 默认 false，标签栏隐藏）
  const tagsHidden = await page.evaluate(() => {
    const app = document.querySelector('#app').__vue_app__
    const pinia = app.config.globalProperties.$pinia
    const s = pinia && pinia._s.get('app')
    return s ? !s.tagsView : null
  })
  return JSON.stringify({ base, after, cliDelta, listDelta, firstLoadExact, tagsHidden })
}
