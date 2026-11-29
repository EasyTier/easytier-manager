// 补充验证：切走再返回时组件实例是否复用（keep-alive 生效的直接证据：uid 不变）
;async (page) => {
  const uidOf = () =>
    page.evaluate(() => {
      const app = document.querySelector('#app').__vue_app__
      const seen = new Set()
      let target = null
      function walkV(v, d) {
        if (!v || d > 50) return
        if (v.component) probe(v.component)
        if (Array.isArray(v.children)) v.children.forEach((c) => walkV(c, d + 1))
        else if (v.children && typeof v.children === 'object') {
          Object.values(v.children).forEach((c) => walkV(c, d + 1))
        }
      }
      function probe(inst) {
        if (!inst || seen.has(inst.uid)) return
        seen.add(inst.uid)
        const n = inst.type && (inst.type.name || inst.type.__name)
        if (n === 'NetworkOverview') {
          target = inst
          return
        }
        if (inst.subTree) walkV(inst.subTree, 0)
      }
      probe(app._instance)
      return target ? target.uid : null
    })
  await page.evaluate(() => {
    let t = null
    document.querySelectorAll('p').forEach((p) => {
      if (p.textContent === '工作台') t = p
    })
    if (t) t.click()
  })
  await page.waitForFunction(() => location.hash === '#/', { timeout: 8000 })
  await page.evaluate(() => {
    let t = null
    document.querySelectorAll('p').forEach((p) => {
      if (p.textContent === '运行总览') t = p
    })
    if (t) t.click()
  })
  await page.waitForFunction(() => location.hash === '#/overview', { timeout: 8000 })
  const uid1 = await uidOf()
  await page.evaluate(() => {
    let t = null
    document.querySelectorAll('p').forEach((p) => {
      if (p.textContent === '设置') t = p
    })
    if (t) t.click()
  })
  await page.waitForFunction(() => location.hash === '#/setting', { timeout: 8000 })
  await page.waitForTimeout(1000)
  await page.evaluate(() => {
    let t = null
    document.querySelectorAll('p').forEach((p) => {
      if (p.textContent === '运行总览') t = p
    })
    if (t) t.click()
  })
  await page.waitForFunction(() => location.hash === '#/overview', { timeout: 8000 })
  const uid2 = await uidOf()
  return JSON.stringify({ uid1, uid2, sameInstanceReused: uid1 === uid2 && uid1 !== null })
}
