import { onActivated } from 'vue'

/** 首次进入或从页面缓存返回时刷新；上次刷新未结束则复用，不重复发起请求。 */
export function usePageRefresh(refresh: (firstVisit: boolean) => Promise<void>) {
  let firstVisit = true
  let refreshing = false
  onActivated(async () => {
    if (refreshing) return
    refreshing = true
    const first = firstVisit
    firstVisit = false
    try {
      await refresh(first)
    } catch (error) {
      console.error('页面后台刷新失败:', error)
    } finally {
      refreshing = false
    }
  })
}
