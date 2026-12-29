import type {
  FileViewerRenderStatus,
  FileViewerRenderStatusIdentity,
  FileViewerRenderStatusReporter,
} from '../contracts/types';

let nextLoadId = 0;

export interface CreateFileViewerRenderStatusControllerOptions {
  rendererId: string;
  filename: string;
  parent?: FileViewerRenderStatusReporter;
  isCurrent: () => boolean;
  onChange: (status: FileViewerRenderStatus) => void;
}

/** Shared by the framework-neutral viewer and compatibility renderer bridges. */
export const createFileViewerRenderStatusController = ({
  rendererId, filename, parent, isCurrent: ownsLoad, onChange,
}: CreateFileViewerRenderStatusControllerOptions) => {
  const loadId = `file-viewer-load-${++nextLoadId}`;
  const identity: FileViewerRenderStatusIdentity = Object.freeze({
    loadId, rendererId, filename,
    scope: parent ? 'embedded' : 'document',
    rootLoadId: parent?.rootLoadId || loadId,
    ...(parent ? { parentLoadId: parent.loadId } : {}),
  });
  let active = true;
  let deferred = false;
  let status: FileViewerRenderStatus = Object.freeze({ ...identity, state: 'loading', mounted: false });
  const isCurrent = () => active && ownsLoad() && (!parent || parent.isCurrent());
  const publish = (next: FileViewerRenderStatus) => {
    if (!isCurrent()) return;
    status = Object.freeze(next);
    onChange(status);
  };
  const reporter: FileViewerRenderStatusReporter = Object.freeze({
    ...identity,
    isCurrent,
    deferReady() {
      if (isCurrent() && !status.mounted && status.state === 'loading') deferred = true;
    },
    ready() {
      if (!isCurrent() || status.state === 'error' || status.readiness === 'renderer') return;
      publish({ ...status, state: 'ready', readiness: 'renderer' });
    },
    error(error: unknown) {
      if (!isCurrent() || status.state === 'error') return;
      publish({ ...status, state: 'error', error });
    },
  });
  return {
    reporter,
    getStatus: () => status,
    start: () => publish(status),
    mounted() {
      if (!isCurrent()) return;
      if (status.state === 'loading' && !deferred) {
        publish({ ...status, mounted: true, state: 'ready', readiness: 'load-complete' });
      } else if (!status.mounted) publish({ ...status, mounted: true });
    },
    destroy() { active = false; },
  };
};
