// 步骤6：验证"默认隐藏标签时首次只加载一次"
// 回到全新页面（模拟首次进入总览），统计从点击菜单进入总览后第一轮的调用次数。
// 轮询间隔 3s，第一轮 = 1 listRunning + 2 route + 2x(node+peer) = 9 次 CLI + 1 次 listRunning。
// 首次加载若重复触发会显著超出该数。
;async (page) => {
  // 切到工作台（避免当前总览页继续轮询的噪声：先离开再回来统计窗口）
  await page.evaluate(() => {
    let t = null
    document.querySelectorAll('p').forEach((p) => {
      if (p.textContent === '工作台') t = p
    })
    if (t) t.click()
  })
  await page.waitForTimeout(1500)
  const base = await page.evaluate(() => ({
    cli: window.__KM_CALLS.cli.length,
    listRunning: window.__KM_CALLS.listRunningCount
  }))
  // 首次（重）进入总览 —— 记录点击后的完整一轮窗口
  await page.evaluate(() => {
    let t = null
    document.querySelectorAll('p').forEach((p) => {
      if (p.textContent === '运行总览') t = p
    })
    if (t) t.click()
  })
  // 等首轮激活刷新完成（mock CLI 延迟 120ms，9 次 CLI 并行 ≈ 0.5s，给足裕量但不跨入第二轮 3s 周期）
  await page.waitForTimeout(2200)
  const afterFirst = await page.evaluate(() => ({
    cli: window.__KM_CALLS.cli.length,
    listRunning: window.__KM_CALLS.listRunningCount
  }))
  // 第一轮激活内 CLI 增量：应为 9（2 route + 4 node/peer ... 实际 2 route + 2 node + 2 peer = 6 CLI + 1 listRunning）
  // 注意 startOverviewLoop 里 refreshAll 的首轮 fetchSilent=false（initialLoaded 已 true 时 silent）
  const cliDelta = afterFirst.cli - base.cli
  const listDelta = afterFirst.listRunning - base.listRunning
  return JSON.stringify({
    base,
    afterFirst,
    cliDelta,
    listDelta,
    singleLoadPerRound: listDelta === 1 && cliDelta >= 6 && cliDelta <= 9
  })
}
