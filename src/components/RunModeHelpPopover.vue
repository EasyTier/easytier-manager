<script setup lang="ts">
import { useI18n } from '@/hooks/web/useI18n'
import type { RunMode } from '@/utils/windowsRuntimeModel'
import { ArrowRight, QuestionFilled } from '@element-plus/icons-vue'
import { computed } from 'vue'
import { useRouter } from 'vue-router'

/**
 * 统一的「运行方式说明」浮层组件。
 * 供工作台状态胶囊、配置页表头与运行总览标题栏复用，避免在页面中重复堆砌问号按钮。
 */
const props = withDefaults(
  defineProps<{
    /** 当前上下文的运行方式（传入时在浮层顶部展示当前状态标签并高亮对应说明） */
    mode?: RunMode
    /** 是否展示前往配置页管理服务的快捷入口 */
    showGoConfig?: boolean
    /** 浮层弹出方向 */
    placement?:
      | 'top'
      | 'top-start'
      | 'top-end'
      | 'bottom'
      | 'bottom-start'
      | 'bottom-end'
      | 'left'
      | 'right'
    /** 浮层宽度 */
    width?: number
    /** 默认触发图标尺寸（仅未提供自定义 reference 插槽时生效） */
    iconSize?: number
  }>(),
  {
    showGoConfig: false,
    placement: 'bottom',
    width: 350,
    iconSize: 15
  }
)

const { t } = useI18n()
const router = useRouter()

/** 当前模式对应的 Tag 语义色 */
const modeTagType = computed(() => {
  switch (props.mode) {
    case 'direct':
      return 'success'
    case 'service':
      return 'primary'
    case 'unknown':
      return 'warning'
    default:
      return 'info'
  }
})

/** 跳转到配置页管理 Windows 服务 */
const handleGoConfig = () => {
  router.push('/config')
}
</script>

<template>
  <el-popover
    :trigger="['hover', 'click']"
    :width="width"
    :placement="placement"
    popper-class="run-mode-help-popper"
  >
    <template #reference>
      <slot name="reference">
        <span
          class="run-mode-help-trigger inline-flex items-center justify-center cursor-pointer"
          role="button"
          tabindex="0"
          :aria-label="t('runtime.help')"
        >
          <el-icon :size="iconSize">
            <QuestionFilled />
          </el-icon>
        </span>
      </slot>
    </template>

    <div class="run-mode-help-card">
      <div class="run-mode-help-header">
        <span class="run-mode-help-title">{{ t('runtime.helpTitle') }}</span>
        <el-tag v-if="mode" :type="modeTagType" size="small" effect="light" round>
          {{ t('runtime.' + mode) }}
        </el-tag>
      </div>

      <div class="run-mode-help-list">
        <div class="run-mode-help-item" :class="{ 'is-active': mode === 'direct' }">
          <div class="run-mode-help-item-head">
            <span class="run-mode-dot is-direct"></span>
            <span class="run-mode-help-item-label">{{ t('runtime.direct') }}</span>
          </div>
          <p class="run-mode-help-item-desc">{{ t('runtime.directHelp') }}</p>
        </div>

        <div class="run-mode-help-item" :class="{ 'is-active': mode === 'service' }">
          <div class="run-mode-help-item-head">
            <span class="run-mode-dot is-service"></span>
            <span class="run-mode-help-item-label">{{ t('runtime.service') }}</span>
          </div>
          <p class="run-mode-help-item-desc">{{ t('runtime.serviceHelp') }}</p>
        </div>
      </div>

      <div class="run-mode-help-footer">
        <el-button
          v-if="showGoConfig"
          type="primary"
          link
          size="small"
          class="run-mode-help-link"
          @click="handleGoConfig"
        >
          <span>{{ t('runtime.goConfigManage') }}</span>
          <el-icon class="ml-2px">
            <ArrowRight />
          </el-icon>
        </el-button>
        <span v-else class="run-mode-help-tip">{{ t('runtime.manageService') }}</span>
      </div>
    </div>
  </el-popover>
</template>

<style lang="less" scoped>
.run-mode-help-trigger {
  color: var(--el-text-color-secondary);
  transition: color 0.2s ease;

  &:hover,
  &:focus-visible {
    color: var(--el-color-primary);
    outline: none;
  }
}

.run-mode-help-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.run-mode-help-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.run-mode-help-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.run-mode-help-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.run-mode-help-item {
  padding: 8px 10px;
  background-color: var(--el-fill-color-light);
  border: 1px solid transparent;
  border-radius: 6px;
  transition: border-color 0.2s ease;

  &.is-active {
    background-color: var(--el-color-primary-light-9);
    border-color: var(--el-color-primary-light-7);
  }
}

.run-mode-help-item-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}

.run-mode-dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;

  &.is-direct {
    background-color: var(--el-color-success);
  }

  &.is-service {
    background-color: var(--el-color-primary);
  }
}

.run-mode-help-item-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.run-mode-help-item-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
}

.run-mode-help-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 6px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.run-mode-help-link {
  padding: 0;
  font-size: 12px;
}

.run-mode-help-tip {
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-text-color-secondary);
}
</style>
