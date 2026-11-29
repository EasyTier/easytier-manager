// 步骤5（修正版）：刷新未完成时旧数据及标签仍在，完成后更新。
// 挂起所有 node 查询，逐个放行，避免遗漏导致永久 pending。
;async (page) => {
  // 先离开再回到总览，清掉上一轮的挂起残留（重新加载更干净：直接 reload）
  await page.reload()
  await page.waitForSelector('#app .v-content-wrap', { timeout: 30000 })
  await page.waitForTimeout(1500)
  // 进入总览
  await page.evaluate(() => {
    let t = null
    document.querySelectorAll('p').forEach((p) => {
      if (p.textContent === '运行总览') t = p
    })
    if (t) t.click()
  })
  await page.waitForFunction(() => location.hash === '#/overview', { timeout: 5000 })
  await page.waitForTimeout(2500)
  const oldUpdatedAt = await page.evaluate(() => {
    const m = document.body.innerText.match(/更新于: ([\d:]+)/)
    return m ? m[1] : ''
  })
  // 安装挂起拦截：所有 node 查询入队挂起
  await page.evaluate(() => {
    const internals = window.__TAURI_INTERNALS__
    const orig = internals.invoke
    window.__KM_HANG_QUEUE = []
    internals.invoke = async (cmd, args, options) => {
      if (
        cmd === 'plugin:shell|execute' &&
        args &&
        args.program === 'easytier-cli' &&
        args.args &&
        args.args.includes('node')
      ) {
        await new Promise((resolve) => window.__KM_HANG_QUEUE.push(resolve))
        return orig(cmd, args, options)
      }
      return orig(cmd, args, options)
    }
    window.__KM_RELEASE_ALL = () => {
      const q = window.__KM_HANG_QUEUE
      window.__KM_HANG_QUEUE = []
      q.forEach((r) => r())
    }
  })
  // 点击"立即刷新"（手动刷新）
  await page.evaluate(() => {
    let b = null
    document.querySelectorAll('button').forEach((x) => {
      if (x.textContent.includes('立即刷新')) b = x
    })
    if (b) b.click()
  })
  await page.waitForTimeout(700)
  // 挂起中：旧数据仍在展示、无加载闪烁
  const during = await page.evaluate(() => {
    const text = document.body.innerText
    let btnLoading = false
    document.querySelectorAll('button').forEach((x) => {
      if (x.textContent.includes('立即刷新') && x.className.includes('is-loading'))
        btnLoading = true
    })
    return {
      hangQueueLen: window.__KM_HANG_QUEUE.length,
      oldDataStillVisible: text.includes('server-a') && text.includes('client-b'),
      stillShowsOldCards: text.includes('节点数'),
      refreshButtonLoading: btnLoading
    }
  })
  // 放行全部挂起查询
  await page.evaluate(() => window.__KM_RELEASE_ALL())
  await page.waitForTimeout(3000)
  const after = await page.evaluate(() => {
    const text = document.body.innerText
    let btnLoading = false
    document.querySelectorAll('button').forEach((x) => {
      if (x.textContent.includes('立即刷新') && x.className.includes('is-loading'))
        btnLoading = true
    })
    return {
      dataStillVisible: text.includes('server-a') && text.includes('client-b'),
      updatedAtAfter: (text.match(/更新于: ([\d:]+)/) || [])[1] || '',
      refreshButtonLoading: btnLoading
    }
  })
  // 再观察 4s：轮询应继续
  const p1 = await page.evaluate(() => window.__KM_CALLS.cli.length)
  await page.waitForTimeout(4200)
  const p2 = await page.evaluate(() => window.__KM_CALLS.cli.length)
  return JSON.stringify({
    oldUpdatedAt,
    during,
    after,
    updatedChanged: after.updatedAtAfter !== oldUpdatedAt,
    refreshCompleted: !after.refreshButtonLoading,
    pollingContinues: p2 > p1
  })
}
