<script setup lang="ts">
import RunModeHelpPopover from '@/components/RunModeHelpPopover.vue'
import { useI18n } from '@/hooks/web/useI18n'
import type { RunMode } from '@/utils/windowsRuntimeModel'
import { computed } from 'vue'

/**
 * 统一的运行方式语义徽章组件。
 * 默认展示带语义色点的简洁 Tag，并在悬停时提示当前模式说明；
 * 如需附加完整的双模式对比说明入口，可显式开启 showHelp。
 */
const props = withDefaults(
  defineProps<{
    /** 运行方式：直接运行 / Windows 服务 / 未运行 / 未知 */
    mode: RunMode
    /** 是否在徽章前显示“运行方式:”前缀标签 */
    showLabel?: boolean
    /** 是否在徽章旁显示统一的说明图标（表格行和卡片列表建议关闭，统一收口到表头/页头） */
    showHelp?: boolean
    /** 悬停徽章本身时是否显示当前模式的一句话提示 */
    showTooltip?: boolean
    /** 说明浮层中是否显示前往配置页快捷入口 */
    showGoConfig?: boolean
  }>(),
  {
    showLabel: false,
    showHelp: false,
    showTooltip: true,
    showGoConfig: false
  }
)

const { t } = useI18n()

/** 不同运行方式对应的语义 Tag 类型 */
const tagType = computed(() => {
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

/** 当前运行方式的单态一句话说明 */
const summaryText = computed(() => t(`runtime.${props.mode}Summary`))
</script>

<template>
  <span class="inline-flex items-center gap-6px">
    <span v-if="showLabel" class="text-13px text-[var(--el-text-color-regular)]">
      {{ t('runtime.label') }}:
    </span>

    <el-tooltip
      v-if="showTooltip && !showHelp"
      :content="summaryText"
      placement="top"
      :show-after="250"
    >
      <el-tag :type="tagType" size="small" effect="light" class="run-mode-tag">
        <span class="run-mode-tag-inner">
          <span class="run-mode-tag-dot" :class="`is-${mode}`"></span>
          <span>{{ t('runtime.' + mode) }}</span>
        </span>
      </el-tag>
    </el-tooltip>

    <el-tag v-else :type="tagType" size="small" effect="light" class="run-mode-tag">
      <span class="run-mode-tag-inner">
        <span class="run-mode-tag-dot" :class="`is-${mode}`"></span>
        <span>{{ t('runtime.' + mode) }}</span>
      </span>
    </el-tag>

    <RunModeHelpPopover v-if="showHelp" :mode="mode" :show-go-config="showGoConfig" />
  </span>
</template>

<style lang="less" scoped>
.run-mode-tag {
  cursor: default;
}

.run-mode-tag-inner {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.run-mode-tag-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;

  &.is-direct {
    background-color: var(--el-color-success);
  }

  &.is-service {
    background-color: var(--el-color-primary);
  }

  &.is-stopped {
    background-color: var(--el-color-info);
  }

  &.is-unknown {
    background-color: var(--el-color-warning);
  }
}
</style>
