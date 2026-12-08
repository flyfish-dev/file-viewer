import { type Ref } from 'vue'
import {
  createFileViewerViewStateController,
  createFileViewerViewStateControllerActionHandlers
} from '@file-viewer/core'
import type {
  FileViewerViewStateChange
} from '@file-viewer/core'

interface UseViewerViewStateOptions {
  output: Ref<HTMLDivElement | null>;
  emitViewStateChange: (change: FileViewerViewStateChange) => void;
}

/**
 * FileViewer 组件层的视图状态同步门面。
 *
 * 投屏、远端协同和恢复阅读进度都围绕这个状态快照工作；具体格式只需要在
 * renderer 内注册 view-state provider，组件层保持统一 API 和事件。
 */
export const useViewerViewState = ({
  output,
  emitViewStateChange
}: UseViewerViewStateOptions) => {
  const createActions = () => createFileViewerViewStateControllerActionHandlers(createFileViewerViewStateController({
    root: () => output.value,
    onChange: emitViewStateChange
  }))
  let actions = createActions()
  let stopped = false
  let disposed = false

  return {
    refreshViewStateProvider: () => actions.refreshViewStateProvider(),
    startViewStateObserver() {
      if (disposed) return null
      // Each render surface owns the subscription and its in-flight requests.
      if (stopped) {
        actions = createActions()
        stopped = false
      }
      return actions.startViewStateObserver()
    },
    stopViewStateObserver() {
      stopped = true
      return actions.stopViewStateObserver()
    },
    destroyViewStateController() {
      disposed = true
      actions.stopViewStateObserver()
    },
    clearViewStateProvider: () => actions.clearViewStateProvider(),
    getViewState: () => actions.getViewState(),
    applyViewState: (...args: Parameters<typeof actions.applyViewState>) => actions.applyViewState(...args)
  }
}
