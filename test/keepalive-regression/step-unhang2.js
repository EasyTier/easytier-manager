// 彻底移除挂起拦截器（替换为直通 invoke），验证轮询恢复正常。
;async (page) => {
  // 放行现有挂起
  await page.evaluate(() => {
    if (window.__KM_RELEASE_ALL) window.__KM_RELEASE_ALL()
  })
  await page.waitForTimeout(2000)
  // 再次放行并移除拦截：把 invoke 换回不挂起的版本（复刻 mock 的分发逻辑，直接调用原始 mock 分发器）
  await page.evaluate(() => {
    const internals = window.__TAURI_INTERNALS__
    if (window.__KM_RELEASE_ALL) window.__KM_RELEASE_ALL()
    // 重建干净的 invoke：直通到原始 mock 分发器（tauri-mock 挂在 __KM_DISPATCH 上的引用不可得，
    // 但当前 invoke 只是多了一层挂起分支；我们直接构造一个不再挂起的转发层：
    // 由于外层 wrapper 的 orig 就是 mock 分发器，捕获它并绕过 wrapper。
    const cur = internals.invoke
    internals.__passThrough = async (cmd, args, options) => {
      // 调用 wrapper 但立即放行挂起：临时清空队列语义
      const p = cur(cmd, args, options)
      return p
    }
    // 简化：hook 挂起分支 —— 在 cur 外再包一层，遇到 node 时同步把队列放行
    internals.invoke = async (cmd, args, options) => {
      const isNode =
        cmd === 'plugin:shell|execute' &&
        args &&
        args.program === 'easytier-cli' &&
        args.args &&
        args.args.includes('node')
      const p = cur(cmd, args, options)
      if (isNode)
        Promise.resolve().then(() => {
          if (window.__KM_RELEASE_ALL) window.__KM_RELEASE_ALL()
        })
      return p
    }
  })
  // 等两轮轮询周期
  await page.waitForTimeout(8000)
  const p1 = await page.evaluate(() => window.__KM_CALLS.cli.length)
  await page.waitForTimeout(7000)
  const p2 = await page.evaluate(() => window.__KM_CALLS.cli.length)
  return JSON.stringify({ p1, p2, pollingResumed: p2 > p1 })
}
