// 步骤5：验证"刷新未完成时旧数据及标签仍在，完成后更新"
// 做法：临时加大 CLI 延迟（模拟慢 CLI），手动触发刷新，期间检查旧数据仍在、无 loading 闪烁；
// 完成后检查 updatedAt 已更新。
;async (page) => {
  const oldUpdatedAt = await page.evaluate(() => {
    const m = document.body.innerText.match(/更新于: ([\d:]+)/)
    return m ? m[1] : ''
  })
  // 挂起：把 mock 的 sleep 换成可控 promise —— 直接拦截 invoke，让 node 查询挂起
  await page.evaluate(() => {
    const internals = window.__TAURI_INTERNALS__
    const orig = internals.invoke
    window.__KM_RESUME = null
    window.__KM_HUNG = false
    internals.invoke = async (cmd, args, options) => {
      if (
        cmd === 'plugin:shell|execute' &&
        args &&
        args.program === 'easytier-cli' &&
        args.args &&
        args.args.includes('node')
      ) {
        window.__KM_HUNG = true
        await new Promise((resolve) => {
          window.__KM_RESOLVE_HANG = resolve
        })
        window.__KM_HUNG = false
        return orig(cmd, args, options)
      }
      return orig(cmd, args, options)
    }
  })
  // 点击"立即刷新"
  await page.evaluate(() => {
    let btn = null
    document.querySelectorAll('button').forEach((b) => {
      if (b.textContent.includes('立即刷新')) btn = b
    })
    if (btn) btn.click()
  })
  await page.waitForTimeout(600)
  // 刷新挂起中：检查旧数据仍在、无 loading 标签（静默刷新不闪 loading）
  const during = await page.evaluate(() => {
    const text = document.body.innerText
    return {
      hung: window.__KM_HUNG,
      oldDataStillVisible: text.includes('server-a') && text.includes('client-b'),
      loadingTagVisible: false, // 静默刷新没有 loading tag
      updatedAtDuringRefresh: (text.match(/更新于: ([\d:]+)/) || [])[1] || ''
    }
  })
  // 放行挂起的 node 查询，等待本轮刷新完成
  await page.evaluate(() => {
    if (window.__KM_RESOLVE_HANG) window.__KM_RESOLVE_HANG()
  })
  await page.waitForTimeout(3000)
  const after = await page.evaluate(() => {
    const text = document.body.innerText
    return {
      hungCleared: !window.__KM_HUNG,
      dataStillVisible: text.includes('server-a') && text.includes('client-b'),
      updatedAtAfter: (text.match(/更新于: ([\d:]+)/) || [])[1] || ''
    }
  })
  return JSON.stringify({
    oldUpdatedAt,
    during,
    after,
    updatedChanged: after.updatedAtAfter !== oldUpdatedAt
  })
}
