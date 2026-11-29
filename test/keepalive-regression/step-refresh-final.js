// 步骤5（终版）：刷新未完成时旧数据及标签仍在，完成后更新。
// 干净环境重做：reload 后进入总览，挂起 node 查询 -> 检查旧数据 -> 放行 -> 检查更新 -> 立即恢复拦截器避免污染后续。
;async (page) => {
  await page.reload()
  await page.waitForSelector('#app .v-content-wrap', { timeout: 30000 })
  await page.waitForTimeout(1200)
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
  // 挂起 node 查询
  await page.evaluate(() => {
    const internals = window.__TAURI_INTERNALS__
    const orig = internals.invoke
    window.__KM_HANG_QUEUE = []
    window.__KM_RELEASE_ALL = () => {
      const q = window.__KM_HANG_QUEUE
      window.__KM_HANG_QUEUE = []
      q.forEach((r) => r())
    }
    internals.invoke = async (cmd, args, options) => {
      if (
        cmd === 'plugin:shell|execute' &&
        args &&
        args.program === 'easytier-cli' &&
        args.args &&
        args.args.includes('node')
      ) {
        await new Promise((resolve) => window.__KM_HANG_QUEUE.push(resolve))
        const out = await orig(cmd, args, options)
        // 放行后立即自解除拦截：恢复直通
        internals.invoke = orig
        return out
      }
      return orig(cmd, args, options)
    }
  })
  // 手动刷新
  await page.evaluate(() => {
    let b = null
    document.querySelectorAll('button').forEach((x) => {
      if (x.textContent.includes('立即刷新')) b = x
    })
    if (b) b.click()
  })
  await page.waitForTimeout(700)
  const during = await page.evaluate(() => {
    const text = document.body.innerText
    let btnLoading = false
    document.querySelectorAll('button').forEach((x) => {
      if (x.textContent.includes('立即刷新') && x.className.includes('is-loading'))
        btnLoading = true
    })
    return {
      hangCount: window.__KM_HANG_QUEUE.length,
      oldDataStillVisible: text.includes('server-a') && text.includes('client-b'),
      refreshButtonLoading: btnLoading
    }
  })
  // 放行
  await page.evaluate(() => window.__KM_RELEASE_ALL())
  await page.waitForTimeout(3500)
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
      refreshCompleted: !btnLoading
    }
  })
  // 验证轮询继续（拦截器已自解除）
  const p1 = await page.evaluate(() => window.__KM_CALLS.cli.length)
  await page.waitForTimeout(7000)
  const p2 = await page.evaluate(() => window.__KM_CALLS.cli.length)
  return JSON.stringify({
    oldUpdatedAt,
    during,
    after,
    updatedChanged: after.updatedAtAfter !== oldUpdatedAt,
    pollingContinues: p2 > p1
  })
}
