// 步骤6（终版）：reload 后 hash 恢复到 #/overview（浏览器记住 hash），先切到工作台再统计。
;async (page) => {
  // 当前已在 #/overview，切到工作台
  await page.evaluate(() => {
    let t = null
    document.querySelectorAll('p').forEach((p) => {
      if (p.textContent === '工作台') t = p
    })
    if (t) t.click()
  })
  await page.waitForFunction(() => location.hash === '#/', { timeout: 8000 })
  await page.waitForTimeout(2500)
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
  await page.waitForFunction(() => location.hash === '#/overview', { timeout: 8000 })
  await page.waitForTimeout(2200)
  const after = await page.evaluate(() => ({
    cli: window.__KM_CALLS.cli.length,
    listRunning: window.__KM_CALLS.listRunningCount
  }))
  const cliDelta = after.cli - base.cli
  const listDelta = after.listRunning - base.listRunning
  const firstLoadExact = listDelta === 1 && cliDelta === 6
  const tagsHidden = await page.evaluate(() => {
    const app = document.querySelector('#app').__vue_app__
    const pinia = app.config.globalProperties.$pinia
    const s = pinia && pinia._s.get('app')
    return s ? !s.tagsView : null
  })
  return JSON.stringify({ base, after, cliDelta, listDelta, firstLoadExact, tagsHidden })
}
