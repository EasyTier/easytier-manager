// 步骤4：从设置页返回总览，验证 keep-alive 缓存生效 + 立即恢复轮询
;async (page) => {
  const awayCli = await page.evaluate(() => window.__KM_CALLS.cli.length)
  const awayUpdatedAt = await page.evaluate(() => window.localStorage.getItem('km-none') || '')
  // 点击菜单切回运行总览
  await page.evaluate(() => {
    let target = null
    document.querySelectorAll('p').forEach((p) => {
      if (p.textContent === '运行总览') target = p
    })
    if (target) target.click()
  })
  // 等待激活刷新完成
  await page.waitForTimeout(2500)
  const back = await page.evaluate(() => {
    const text = document.body.innerText
    return {
      hash: location.hash,
      cli: window.__KM_CALLS.cli.length,
      listRunning: window.__KM_CALLS.listRunningCount,
      hasCard: text.includes('server-a'),
      hasClientB: text.includes('client-b'),
      noLoading: !text.includes('加载中'),
      updatedAt: (text.match(/更新于: ([\d:]+)/) || [])[1] || '',
      peerCount: (text.match(/节点数: (\d+)/) || [])[1] || ''
    }
  })
  return JSON.stringify({
    cliBeforeReturn: awayCli,
    cliAfterReturn: back.cli,
    resumedPolling: back.cli > awayCli,
    cacheHitNoLoading: back.noLoading,
    dataStillThere: back.hasCard && back.hasClientB,
    back
  })
}
