// 步骤3：从总览切走（到设置页），验证隐藏期间不轮询
;async (page) => {
  const before = await page.evaluate(() => ({
    cli: window.__KM_CALLS.cli.length,
    listRunning: window.__KM_CALLS.listRunningCount,
    updatedAt: (document.body.innerText.match(/更新于: ([\d:]+)/) || [])[1] || ''
  }))
  // 点击菜单切到设置页
  await page.evaluate(() => {
    let target = null
    document.querySelectorAll('p').forEach((p) => {
      if (p.textContent === '设置') target = p
    })
    if (target) target.click()
  })
  await page.waitForTimeout(1200)
  const away1 = await page.evaluate(() => ({
    cli: window.__KM_CALLS.cli.length,
    listRunning: window.__KM_CALLS.listRunningCount,
    hash: location.hash
  }))
  // 停留 4 秒（约 1 个轮询周期）观察是否有新调用
  await page.waitForTimeout(4000)
  const away2 = await page.evaluate(() => ({
    cli: window.__KM_CALLS.cli.length,
    listRunning: window.__KM_CALLS.listRunningCount
  }))
  return JSON.stringify({
    before,
    away1,
    awayAfter4s: away2,
    pollingStoppedWhileHidden: away1.cli === away2.cli && away1.listRunning === away2.listRunning
  })
}
