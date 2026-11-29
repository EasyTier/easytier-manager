// 步骤6（修正）：先离开总览（到工作台，用 router 导航确保生效），再返回，统计一轮窗口。
;async (page) => {
  // 通过点击菜单切到工作台
  await page.evaluate(() => {
    let t = null
    document.querySelectorAll('p').forEach((p) => {
      if (p.textContent === '工作台') t = p
    })
    if (t) t.click()
  })
  // 等待路由切换与稳定（离开后轮询停止）
  await page.waitForFunction(() => location.hash === '#/', { timeout: 5000 })
  await page.waitForTimeout(3600)
  const base = await page.evaluate(() => ({
    cli: window.__KM_CALLS.cli.length,
    listRunning: window.__KM_CALLS.listRunningCount,
    hash: location.hash
  }))
  // 返回总览
  await page.evaluate(() => {
    let t = null
    document.querySelectorAll('p').forEach((p) => {
      if (p.textContent === '运行总览') t = p
    })
    if (t) t.click()
  })
  await page.waitForFunction(() => location.hash === '#/overview', { timeout: 5000 })
  // 等待第一轮激活刷新完成（9 CLI 并行 + mock 延迟，2.2s 内完成且不跨入 3s 轮询周期）
  await page.waitForTimeout(2200)
  const afterFirst = await page.evaluate(() => ({
    cli: window.__KM_CALLS.cli.length,
    listRunning: window.__KM_CALLS.listRunningCount,
    hash: location.hash
  }))
  const cliDelta = afterFirst.cli - base.cli
  const listDelta = afterFirst.listRunning - base.listRunning
  return JSON.stringify({
    base,
    afterFirst,
    cliDelta,
    listDelta,
    oneRefreshOnReturn: listDelta === 1 && cliDelta >= 6 && cliDelta <= 9
  })
}
